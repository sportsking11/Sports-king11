const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const fs = require("fs");

const app = express();
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "sports-king.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user',
 enabled INTEGER NOT NULL DEFAULT 1,
 points INTEGER NOT NULL DEFAULT 1000,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS matches (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 sport TEXT NOT NULL,
 title TEXT NOT NULL,
 starts_at TEXT,
 status TEXT NOT NULL DEFAULT 'open'
);
CREATE TABLE IF NOT EXISTS picks (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL,
 match_id INTEGER NOT NULL,
 selection TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(user_id, match_id),
 FOREIGN KEY(user_id) REFERENCES users(id),
 FOREIGN KEY(match_id) REFERENCES matches(id)
);
`);

const adminId = process.env.ADMIN_ID;
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminId || !adminPassword || adminPassword === "change-this-to-a-strong-password") {
  console.warn("Set ADMIN_ID and a strong ADMIN_PASSWORD in your hosting environment.");
} else {
  const exists = db.prepare("SELECT id FROM users WHERE username=?").get(adminId);
  if (!exists) {
    db.prepare("INSERT INTO users(username,password_hash,role,points) VALUES(?,?,?,?)")
      .run(adminId, bcrypt.hashSync(adminPassword, 12), "admin", 0);
  }
}

if (db.prepare("SELECT COUNT(*) AS n FROM matches").get().n === 0) {
  const add = db.prepare("INSERT INTO matches(sport,title,starts_at) VALUES(?,?,?)");
  add.run("Cricket", "Demo: India vs Australia", "Demo match");
  add.run("Football", "Demo: City vs United", "Demo match");
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: dataDir }),
  secret: process.env.SESSION_SECRET || "local-demo-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7*24*60*60*1000 }
}));
app.use(express.static(path.join(__dirname, "public")));
const authLimit = rateLimit({ windowMs: 15*60*1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });

function currentUser(req) {
  if (!req.session.userId) return null;
  return db.prepare("SELECT id,username,role,enabled,points FROM users WHERE id=?").get(req.session.userId);
}
function requireLogin(req,res,next) {
  const u = currentUser(req);
  if (!u || !u.enabled) return res.status(401).json({error:"Please log in."});
  req.user = u; next();
}
function requireAdmin(req,res,next) {
  if (req.user.role !== "admin") return res.status(403).json({error:"Admin only."});
  next();
}

app.post("/api/register", authLimit, (req,res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!/^[a-zA-Z0-9_]{4,24}$/.test(username) || password.length < 8)
    return res.status(400).json({error:"User ID 4-24 letters/numbers/_ and password at least 8 characters."});
  try {
    const result = db.prepare("INSERT INTO users(username,password_hash) VALUES(?,?)")
      .run(username, bcrypt.hashSync(password, 12));
    req.session.userId = result.lastInsertRowid;
    res.json({ok:true});
  } catch { res.status(409).json({error:"This User ID is already taken."}); }
});
app.post("/api/login", authLimit, (req,res) => {
  const u = db.prepare("SELECT * FROM users WHERE username=?").get(String(req.body.username||"").trim());
  if (!u || !u.enabled || !bcrypt.compareSync(String(req.body.password||""), u.password_hash))
    return res.status(401).json({error:"Incorrect login or account disabled."});
  req.session.userId = u.id;
  res.json({ok:true});
});
app.post("/api/logout", (req,res) => req.session.destroy(() => res.json({ok:true})));
app.get("/api/me", (req,res) => res.json({user:currentUser(req)}));
app.get("/api/matches", requireLogin, (req,res) => {
  const rows = db.prepare("SELECT * FROM matches ORDER BY id DESC").all();
  const picks = db.prepare("SELECT match_id,selection FROM picks WHERE user_id=?").all(req.user.id);
  res.json({matches:rows,picks});
});
app.post("/api/pick", requireLogin, (req,res) => {
  const matchId = Number(req.body.matchId);
  const selection = String(req.body.selection||"").trim().slice(0,50);
  const match = db.prepare("SELECT * FROM matches WHERE id=? AND status='open'").get(matchId);
  if (!match || !selection) return res.status(400).json({error:"Match closed or invalid selection."});
  try {
    db.prepare("INSERT INTO picks(user_id,match_id,selection) VALUES(?,?,?)").run(req.user.id,matchId,selection);
    res.json({ok:true});
  } catch { res.status(409).json({error:"You have already made a pick for this match."}); }
});
app.get("/api/leaderboard", requireLogin, (req,res) => {
  res.json({users:db.prepare("SELECT username,points FROM users WHERE enabled=1 AND role='user' ORDER BY points DESC LIMIT 20").all()});
});
app.get("/api/admin/users", requireLogin, requireAdmin, (req,res) => {
  res.json({users:db.prepare("SELECT id,username,role,enabled,points,created_at FROM users ORDER BY id DESC").all()});
});
app.post("/api/admin/user-status", requireLogin, requireAdmin, (req,res) => {
  const id=Number(req.body.id), enabled=req.body.enabled ? 1 : 0;
  db.prepare("UPDATE users SET enabled=? WHERE id=? AND role='user'").run(enabled,id);
  res.json({ok:true});
});
app.post("/api/admin/matches", requireLogin, requireAdmin, (req,res) => {
  const sport=String(req.body.sport||"").trim().slice(0,30);
  const title=String(req.body.title||"").trim().slice(0,100);
  if(!sport || !title) return res.status(400).json({error:"Sport and match title required."});
  db.prepare("INSERT INTO matches(sport,title,starts_at) VALUES(?,?,?)").run(sport,title,"To be announced");
  res.json({ok:true});
});
app.post("/api/admin/match-status", requireLogin, requireAdmin, (req,res) => {
  db.prepare("UPDATE matches SET status=? WHERE id=?").run(req.body.status==="closed"?"closed":"open",Number(req.body.id));
  res.json({ok:true});
});
app.get("*", (req,res) => res.sendFile(path.join(__dirname,"public","index.html")));
const port=process.env.PORT||3000;
app.listen(port,()=>console.log("SPORTS KING demo listening on "+port));
