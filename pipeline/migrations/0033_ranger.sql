CREATE TABLE ranger_invites(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL,email TEXT NOT NULL,province TEXT NOT NULL,unit TEXT NOT NULL,
 expires INTEGER NOT NULL,accepted TEXT,cancelled INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ranger_open ON ranger_invites(province,email,expires);
-- Grant and audit in the same statement. Revocation invalidates outstanding invitations.
CREATE TRIGGER ranger_accept AFTER UPDATE OF accepted ON ranger_invites
WHEN OLD.accepted IS NULL AND NEW.accepted IS NOT NULL BEGIN
 INSERT INTO ops_memberships(email,province_code,role,unit,active)
 VALUES(NEW.email,NEW.province,'officer',NEW.unit,1)
 ON CONFLICT(email,province_code,role) DO UPDATE SET active=1,unit=excluded.unit;
 INSERT INTO ops_membership_audit(id,actor_id,subject,province_code,role,active,created_at)
 VALUES(NEW.id,NEW.owner,NEW.email,NEW.province,'officer',1,NEW.accepted);
END;
CREATE TRIGGER ranger_close AFTER INSERT ON ops_membership_audit
WHEN NEW.role IN ('admin','officer') BEGIN
 UPDATE ranger_invites SET cancelled=1 WHERE province=NEW.province_code AND accepted IS NULL
 AND ((NEW.role='officer' AND email=NEW.subject) OR (NEW.role='admin' AND owner=NEW.subject AND NEW.active=0));
END;
CREATE TABLE ranger_channels(
 email TEXT NOT NULL,province TEXT NOT NULL,channel TEXT NOT NULL,destination TEXT NOT NULL,
 since TEXT NOT NULL,PRIMARY KEY(email,province,channel)
);
CREATE TABLE ranger_links(token TEXT PRIMARY KEY,email TEXT NOT NULL,province TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TRIGGER ranger_disable AFTER UPDATE OF active ON ops_memberships WHEN NEW.active=0 BEGIN
 DELETE FROM ranger_links WHERE email=NEW.email AND province=NEW.province_code;
 DELETE FROM ranger_channels WHERE email=NEW.email AND province=NEW.province_code;
END;
CREATE TABLE ranger_delivery(
 event TEXT,email TEXT,province TEXT,channel TEXT,attempts INTEGER DEFAULT 1,
 retry INTEGER,done INTEGER DEFAULT 0,PRIMARY KEY(event,email,province,channel)
);
CREATE TABLE ranger_state(k TEXT PRIMARY KEY,v TEXT NOT NULL);
