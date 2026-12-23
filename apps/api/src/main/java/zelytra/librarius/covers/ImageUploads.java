package zelytra.librarius.covers;

import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response.Status;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;

/**
 * Pictures sent by members — profile pictures (#500), covers (#198) — handled as untrusted input.
 *
 * <ul>
 *   <li>The size is capped before anything is decoded, and only JPEG and PNG are accepted —
 *       recognised by their <em>magic bytes</em>, never by the declared type or a file name, so
 *       an SVG, an HTML page or a script renamed {@code .png} is refused (415).</li>
 *   <li>The dimensions are read from the header and checked before the pixels are allocated: a
 *       small file announcing a huge image (a decompression bomb) is refused (413).</li>
 *   <li>What is stored is never the upload but a JPEG written here from its pixels. EXIF — a
 *       phone photo's GPS position among it — and anything hidden after the image data are
 *       gone.</li>
 * </ul>
 */
public final class ImageUploads {

    static final int MAX_BYTES = 2 * 1024 * 1024;
    static final int MAX_SIDE = 8000;
    static final long MAX_PIXELS = 40_000_000L;

    private ImageUploads() {
    }

    /** The pixels of an accepted upload; 400 empty, 413 too heavy or too large, 415 anything else. */
    public static BufferedImage decode(byte[] upload) {
        if (upload == null || upload.length == 0) {
            throw new WebApplicationException("Aucune image reçue.", Status.BAD_REQUEST);
        }
        if (upload.length > MAX_BYTES) {
            throw new WebApplicationException("Image trop lourde (2 Mo au plus).", Status.REQUEST_ENTITY_TOO_LARGE);
        }
        if (!isJpeg(upload) && !isPng(upload)) {
            throw unsupported();
        }
        return read(upload);
    }

    /** {@code image} as a JPEG with no metadata. */
    public static byte[] jpeg(BufferedImage image, float quality) {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        try {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(quality);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (MemoryCacheImageOutputStream stream = new MemoryCacheImageOutputStream(bytes)) {
                writer.setOutput(stream);
                writer.write(null, new IIOImage(image, null, null), param);
            }
            return bytes.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("JPEG encoding failed", e);
        } finally {
            writer.dispose();
        }
    }

    private static boolean isJpeg(byte[] b) {
        return b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF;
    }

    private static boolean isPng(byte[] b) {
        byte[] signature = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
        if (b.length < signature.length) {
            return false;
        }
        for (int i = 0; i < signature.length; i++) {
            if (b[i] != signature[i]) {
                return false;
            }
        }
        return true;
    }

    /** Decodes the image, its dimensions checked from the header before the pixels exist. */
    private static BufferedImage read(byte[] upload) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(upload))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                throw unsupported();
            }
            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase();
                if (!format.equals("jpeg") && !format.equals("png")) {
                    throw unsupported();
                }
                reader.setInput(in, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1) {
                    throw unsupported();
                }
                if (width > MAX_SIDE || height > MAX_SIDE || (long) width * height > MAX_PIXELS) {
                    throw new WebApplicationException("Image trop grande.", Status.REQUEST_ENTITY_TOO_LARGE);
                }
                BufferedImage image = reader.read(0);
                if (image == null) {
                    throw unsupported();
                }
                return image;
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            if (e instanceof WebApplicationException web) {
                throw web;
            }
            throw unsupported();
        }
    }

    private static WebApplicationException unsupported() {
        return new WebApplicationException("Seules les images JPEG et PNG sont acceptées.",
                Status.UNSUPPORTED_MEDIA_TYPE);
    }
}
