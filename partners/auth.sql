CREATE TABLE IF NOT EXISTS applications(
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('business','project')),
 name TEXT NOT NULL, website TEXT NOT NULL, email TEXT NOT NULL, purpose TEXT NOT NULL,
 intent TEXT NOT NULL CHECK(intent IN ('access','cooperate','sponsor')), consent INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','revoked','contacted')),
 scope TEXT, digest TEXT UNIQUE, client TEXT, hook TEXT, delivered INTEGER DEFAULT 0,
 attempts INTEGER DEFAULT 0, retry INTEGER DEFAULT 0, reviewed INTEGER, reviewer TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ft_once ON applications(website,email,intent) WHERE status IN ('pending','approved');
CREATE UNIQUE INDEX IF NOT EXISTS ft_oauth ON applications(client,email) WHERE status='approved';
CREATE TABLE IF NOT EXISTS quotas(id TEXT, period INTEGER, n INTEGER, PRIMARY KEY(id,period));
CREATE TABLE IF NOT EXISTS audit(at_ms INTEGER, actor TEXT, target TEXT, action TEXT);
CREATE TABLE IF NOT EXISTS admins(email TEXT PRIMARY KEY);
