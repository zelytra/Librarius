-- Poetry becomes a kind of its own (#818): `zelytra.librarius.domain.Kind` gains POETRY.
--
-- As with V15, `work.kind` and `series.kind` are `VARCHAR(16) NOT NULL` with no CHECK
-- constraint, so the column already accepts the new value and nothing is altered. Only the
-- column comments, which list the kinds, are brought up to date.

COMMENT ON COLUMN work.kind IS
    'Medium of the work: BOOK | MANGA | COMIC | GRAPHIC_NOVEL | AUDIOBOOK | POETRY (domain.Kind)';

COMMENT ON COLUMN series.kind IS
    'Medium of the series: BOOK | MANGA | COMIC | GRAPHIC_NOVEL | AUDIOBOOK | POETRY (domain.Kind)';
