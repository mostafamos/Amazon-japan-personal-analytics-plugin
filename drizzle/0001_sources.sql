CREATE TABLE source_pages(
 owner TEXT NOT NULL, job TEXT NOT NULL, file_no INTEGER NOT NULL, part INTEGER NOT NULL,
 title TEXT NOT NULL, headers TEXT NOT NULL, records TEXT NOT NULL, original TEXT,
 created INTEGER DEFAULT (unixepoch()), PRIMARY KEY(owner,job,file_no,part)
);
