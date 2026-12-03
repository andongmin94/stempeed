-- SPDX-License-Identifier: Apache-2.0
-- Opt-in migration for the isolated embedded HSQL example.
ALTER TABLE LETTNBBS ADD COLUMN STEMPEED_VERSION BIGINT DEFAULT 0 NOT NULL;

-- Track title/body changes made through either the editor or the official board mapper.
CREATE TRIGGER STEMPEED_ARTICLE_VERSION BEFORE UPDATE OF NTT_SJ, NTT_CN ON LETTNBBS
  REFERENCING OLD ROW AS previous_row NEW ROW AS next_row
  FOR EACH ROW SET next_row.STEMPEED_VERSION = previous_row.STEMPEED_VERSION + 1;
