CREATE TABLE IF NOT EXISTS release(
 id INTEGER PRIMARY KEY CHECK(id=1), version TEXT, stamp INTEGER, coverage TEXT,
 credits TEXT, policy TEXT
);
CREATE TABLE IF NOT EXISTS records(
 id TEXT PRIMARY KEY, province TEXT NOT NULL, kind TEXT NOT NULL, stamp INTEGER NOT NULL,
 payload TEXT NOT NULL, revision INTEGER NOT NULL, published INTEGER NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, replacement TEXT
);
CREATE INDEX IF NOT EXISTS ft_geo ON records(province,active,kind,stamp);
CREATE TABLE IF NOT EXISTS blocked(id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS changes(seq INTEGER PRIMARY KEY AUTOINCREMENT,
 id TEXT NOT NULL, province TEXT NOT NULL, revision INTEGER NOT NULL, action TEXT NOT NULL,
 published INTEGER NOT NULL, replacement TEXT);
CREATE INDEX IF NOT EXISTS ft_feed ON changes(province,seq);
CREATE TRIGGER IF NOT EXISTS ft_created AFTER INSERT ON records BEGIN
 INSERT INTO changes(id,province,revision,action,published) VALUES(NEW.id,NEW.province,NEW.revision,'add',NEW.published);
END;
CREATE TRIGGER IF NOT EXISTS ft_updated AFTER UPDATE ON records BEGIN
 INSERT INTO changes(id,province,revision,action,published)
 SELECT OLD.id,OLD.province,NEW.revision,'withdraw',NEW.published WHERE OLD.province<>NEW.province;
 INSERT INTO changes(id,province,revision,action,published,replacement) VALUES(
 NEW.id,NEW.province,NEW.revision,CASE WHEN NEW.replacement IS NOT NULL THEN 'merge'
 WHEN NEW.active=0 THEN 'withdraw' WHEN OLD.active=0 OR OLD.province<>NEW.province THEN 'add' ELSE 'correct' END,NEW.published,NEW.replacement);
END;
CREATE TRIGGER IF NOT EXISTS ft_block AFTER INSERT ON blocked BEGIN
 UPDATE records SET active=0,payload='{}',revision=revision+1,published=unixepoch()*1000
 WHERE id=NEW.id AND active=1;
END;
