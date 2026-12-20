CREATE TABLE ledger (
 owner TEXT NOT NULL, event_key TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL,
 order_id TEXT NOT NULL, product TEXT NOT NULL, asin TEXT NOT NULL, quantity INTEGER NOT NULL,
 yen INTEGER, status TEXT NOT NULL, PRIMARY KEY(owner,event_key)
);
--> statement-breakpoint
CREATE INDEX history ON ledger(owner,day);
--> statement-breakpoint
CREATE TABLE staging(owner TEXT, job TEXT, pos INTEGER, payload TEXT NOT NULL, created INTEGER DEFAULT (unixepoch()), PRIMARY KEY(owner,job,pos));
--> statement-breakpoint
CREATE TABLE imports(owner TEXT, job TEXT, imported TEXT, skipped INTEGER, ignored INTEGER, records INTEGER, PRIMARY KEY(owner,job));
