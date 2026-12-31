CREATE TABLE people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  normalized TEXT NOT NULL UNIQUE,
  secret TEXT NOT NULL UNIQUE,
  created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE likes (
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  clip TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (person,clip)
);
--> statement-breakpoint
CREATE INDEX likes_by_clip ON likes(clip,created);
--> statement-breakpoint
CREATE TABLE uploads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  duration REAL NOT NULL,
  created INTEGER NOT NULL
);
