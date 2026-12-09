-- #772: a made-up ISBN (« 1234 ») was looked up at the BnF, whose index answered with some other
-- record, and that record's price was kept. An ISBN that is not thirteen digits from a Bookland
-- prefix is no book's, so the price it carries is cleared; the lookup no longer asks about one.
UPDATE edition
SET list_price = NULL,
    list_price_currency = NULL
WHERE list_price IS NOT NULL
  AND (isbn13 IS NULL OR isbn13 !~ '^97[89][0-9]{10}$');
