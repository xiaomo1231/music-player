//! 乐谱：Guitar Pro / MusicXML 等谱子入库。
//! 谱子内容（标题、艺人、声部、速度……）由前端用 alphaTab 解析后通过 score_save_meta 写回，
//! 这里入库时只按路径先猜一个标题和乐队，保证解析前也能显示。
use crate::{indexer, parse, AppState};
use anyhow::Result;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::State;

pub fn init(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS scores(
           file_id INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
           title TEXT NOT NULL,
           artist TEXT NOT NULL DEFAULT '',   -- 乐队 / 艺人：谱子里写的优先，其次文件夹名、文件名
           album TEXT NOT NULL DEFAULT '',
           format TEXT NOT NULL,              -- gp3 / gp5 / gpx / gp / musicxml / mxl / capx / xml
           tracks TEXT NOT NULL DEFAULT '[]', -- 声部列表（JSON，前端写）
           tags TEXT NOT NULL DEFAULT '',     -- 谱子类型 / 乐器，逗号分隔：guitar,bass,drums,keys,band…
           tempo INTEGER NOT NULL DEFAULT 0,
           bars INTEGER NOT NULL DEFAULT 0,
           duration REAL NOT NULL DEFAULT 0,  -- 秒
           parsed INTEGER NOT NULL DEFAULT 0, -- 0 = 还没解析过；前端解析失败写 -1
           last_open INTEGER
         );",
    )?;
    Ok(())
}

pub fn setup(_app: &tauri::AppHandle) {}

/// 通用的谱子文件夹名：不当成乐队名
const GENERIC_DIRS: &[&str] = &[
    "谱子",
    "乐谱",
    "曲谱",
    "吉他谱",
    "贝斯谱",
    "鼓谱",
    "六线谱",
    "五线谱",
    "总谱",
    "谱",
    "score",
    "scores",
    "sheet",
    "sheets",
    "tab",
    "tabs",
    "guitar pro",
    "guitarpro",
    "gp",
    "gp5",
    "gpx",
    "musicxml",
    "下载",
    "downloads",
    "download",
    "desktop",
    "桌面",
    "新建文件夹",
    "documents",
    "文档",
];

/// 按路径猜 (标题, 乐队)：文件名“乐队 - 歌名”，否则上一级文件夹名当乐队（通用文件夹名除外）
pub fn guess_from_path(p: &Path) -> (String, String) {
    let stem = p.file_stem().map(|s| s.to_string_lossy().trim().to_string()).unwrap_or_default();
    for sep in [" - ", " – ", " — "] {
        if let Some((a, t)) = stem.split_once(sep) {
            let (a, t) = (a.trim(), t.trim());
            // 纯数字开头（“01-歌名”）是序号，不是乐队
            if !a.is_empty() && !t.is_empty() && !a.chars().all(|c| c.is_ascii_digit()) {
                return (t.to_string(), a.to_string());
            }
        }
    }
    let dir = p
        .parent()
        .and_then(|d| d.file_name())
        .map(|s| s.to_string_lossy().trim().to_string())
        .unwrap_or_default();
    let artist = if dir.is_empty() || GENERIC_DIRS.contains(&dir.to_lowercase().as_str()) {
        String::new()
    } else {
        dir
    };
    (stem, artist)
}

/// 入库（扫描 / 拖入共用）；文件变了就清掉解析结果，等前端重新解析
pub fn index(conn: &Connection, file_id: i64, path: &Path) -> Result<()> {
    init(conn)?;
    let (title, artist) = guess_from_path(path);
    let fmt = parse::ext(path);
    conn.execute(
        "INSERT INTO scores(file_id,title,artist,format) VALUES(?1,?2,?3,?4)
         ON CONFLICT(file_id) DO UPDATE SET title=excluded.title,artist=excluded.artist,format=excluded.format,
           tracks='[]',tags='',tempo=0,bars=0,duration=0,parsed=0",
        params![file_id, title, artist, fmt],
    )?;
    indexer::set_search(conn, file_id, "score", &title, &artist)?;
    Ok(())
}

#[derive(Serialize, Debug)]
pub struct ScoreItem {
    pub id: i64,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub format: String,
    pub tracks: serde_json::Value,
    pub tags: String,
    pub tempo: i64,
    pub bars: i64,
    pub duration: f64,
    pub parsed: i64,
    pub last_open: Option<i64>,
    pub added_at: i64,
}

pub fn list(conn: &Connection) -> Result<Vec<ScoreItem>> {
    init(conn)?;
    let mut st = conn.prepare(
        "SELECT f.id,f.path,s.title,s.artist,s.album,s.format,s.tracks,s.tags,s.tempo,s.bars,s.duration,s.parsed,s.last_open,f.added_at
         FROM scores s JOIN files f ON f.id=s.file_id WHERE f.missing=0 AND f.kind='score'",
    )?;
    let rows = st.query_map([], |r| {
        let tracks: String = r.get(6)?;
        Ok(ScoreItem {
            id: r.get(0)?,
            path: r.get(1)?,
            title: r.get(2)?,
            artist: r.get(3)?,
            album: r.get(4)?,
            format: r.get(5)?,
            tracks: serde_json::from_str(&tracks).unwrap_or(serde_json::Value::Array(vec![])),
            tags: r.get(7)?,
            tempo: r.get(8)?,
            bars: r.get(9)?,
            duration: r.get(10)?,
            parsed: r.get(11)?,
            last_open: r.get(12)?,
            added_at: r.get(13)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// 前端解析出来的信息；空字符串表示谱子里没写，保留按路径猜的值
#[derive(Deserialize, Debug, Default)]
pub struct Meta {
    pub ok: bool,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub tracks: serde_json::Value,
    #[serde(default)]
    pub tags: String,
    #[serde(default)]
    pub tempo: i64,
    #[serde(default)]
    pub bars: i64,
    #[serde(default)]
    pub duration: f64,
}

pub fn save_meta(conn: &Connection, id: i64, m: &Meta) -> Result<()> {
    init(conn)?;
    if !m.ok {
        conn.execute("UPDATE scores SET parsed=-1 WHERE file_id=?1", [id])?;
        return Ok(());
    }
    let tracks = if m.tracks.is_array() { m.tracks.to_string() } else { "[]".into() };
    conn.execute(
        "UPDATE scores SET title=CASE WHEN ?2='' THEN title ELSE ?2 END, artist=CASE WHEN ?3='' THEN artist ELSE ?3 END,
           album=?4, tracks=?5, tags=?6, tempo=?7, bars=?8, duration=?9, parsed=1 WHERE file_id=?1",
        params![id, m.title.trim(), m.artist.trim(), m.album.trim(), tracks, m.tags, m.tempo, m.bars, m.duration],
    )?;
    let (title, artist): (String, String) = conn.query_row("SELECT title,artist FROM scores WHERE file_id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    indexer::set_search(conn, id, "score", &title, &format!("{artist} {}", m.album.trim()))?;
    Ok(())
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
pub fn score_list(st: State<'_, AppState>) -> Result<Vec<ScoreItem>, String> {
    list(&st.db.lock()).map_err(err)
}

#[tauri::command]
pub fn score_save_meta(st: State<'_, AppState>, id: i64, meta: Meta) -> Result<(), String> {
    save_meta(&st.db.lock(), id, &meta).map_err(err)
}

#[tauri::command]
pub fn score_opened(st: State<'_, AppState>, id: i64) -> Result<(), String> {
    let c = st.db.lock();
    c.execute("UPDATE scores SET last_open=?1 WHERE file_id=?2", params![crate::db::now(), id])
        .map_err(err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn g(s: &str) -> (String, String) {
        guess_from_path(&PathBuf::from(s.replace('\\', "/")))
    }

    #[test]
    fn guess_title_and_band() {
        assert_eq!(g(r"D:\谱子\Beyond - 海阔天空.gp5"), ("海阔天空".into(), "Beyond".into()));
        assert_eq!(g(r"D:\谱子\五月天\倔强.gpx"), ("倔强".into(), "五月天".into()));
        assert_eq!(g(r"D:\谱子\倔强.gp"), ("倔强".into(), "".into()));
        assert_eq!(g(r"D:\Tabs\01-Intro.gp5"), ("01-Intro".into(), "".into()));
    }

    #[test]
    fn index_and_save_meta() {
        let conn = crate::db::open_memory().unwrap();
        init(&conn).unwrap();
        conn.execute(
            "INSERT INTO files(path,kind,size,mtime,added_at) VALUES('D:/谱子/五月天/倔强.gp','score',1,1,1)",
            [],
        )
        .unwrap();
        let id = conn.last_insert_rowid();
        index(&conn, id, Path::new("D:/谱子/五月天/倔强.gp")).unwrap();
        let l = list(&conn).unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].artist, "五月天");
        assert_eq!(l[0].parsed, 0);
        // 谱子里没写艺人：保留文件夹名
        let m = Meta {
            ok: true,
            title: "倔强 (Live)".into(),
            tracks: serde_json::json!([{ "name": "Guitar", "kind": "guitar" }]),
            tags: "guitar".into(),
            tempo: 120,
            ..Default::default()
        };
        save_meta(&conn, id, &m).unwrap();
        let l = list(&conn).unwrap();
        assert_eq!(l[0].title, "倔强 (Live)");
        assert_eq!(l[0].artist, "五月天");
        assert_eq!(l[0].parsed, 1);
        assert_eq!(l[0].tracks[0]["kind"], "guitar");
        // 文件变了重新入库：解析结果清掉
        index(&conn, id, Path::new("D:/谱子/五月天/倔强.gp")).unwrap();
        assert_eq!(list(&conn).unwrap()[0].parsed, 0);
        save_meta(&conn, id, &Meta::default()).unwrap();
        assert_eq!(list(&conn).unwrap()[0].parsed, -1);
    }
}
