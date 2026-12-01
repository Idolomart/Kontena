-- Onboarding answers and product categories (used for filtering on the store page)
ALTER TABLE stores ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE stores ADD COLUMN sells_on TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN category TEXT NOT NULL DEFAULT '';
