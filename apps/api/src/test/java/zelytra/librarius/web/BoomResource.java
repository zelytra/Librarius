package zelytra.librarius.web;

import io.quarkus.security.Authenticated;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;

/** Test-only: an endpoint that fails the way a bug does, for the server error reporting (#490). */
@Path("/api/test/boom")
@Authenticated
public class BoomResource {

    static final String MESSAGE = "boom for the error reporting test";
    static final String ROOT_CAUSE = "the real cause, under a wrapper";

    @GET
    public String boom() {
        throw new IllegalStateException(MESSAGE);
    }

    /** Fails the way a CDI-intercepted bean does (#721): the real error under a wrapper. */
    @GET
    @Path("wrapped")
    public String wrapped() {
        throw new RuntimeException("Error invoking subclass method",
                new IllegalStateException("in between", new IllegalArgumentException(ROOT_CAUSE)));
    }
}
