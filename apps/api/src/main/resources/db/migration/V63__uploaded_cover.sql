-- Covers sent by members (#198), kept in the database like the profile pictures (V39): each is
-- re-encoded server-side to a JPEG of 600 pixels at most, a few tens of kilobytes, so the backups
-- cover them with nothing else to run or secure.
--
-- A row says nothing of who sent it: the catalog edit that carries its address does, and is what
-- an admin reviews and reverts.
CREATE TABLE uploaded_cover (
    id         UUID        PRIMARY KEY,
    content    BYTEA       NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
