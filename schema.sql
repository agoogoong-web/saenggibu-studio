-- 배포 때 이 파일이 데이터베이스에 적용된다. 바꿀 때는 기존 표를 지우지 말고 더하기만 한다.
CREATE TABLE IF NOT EXISTS rate_limit (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- 앱 설정(담임 반, 비밀번호 해시 등). value 는 JSON.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

-- 로그인 세션(선생님 한 명이 쓰는 앱)
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

-- 명렬표: 학생 한 명 = 한 줄. 진로 희망·특성·키워드는 선생님이 적는 관찰.
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  ban TEXT NOT NULL DEFAULT '',
  math INTEGER NOT NULL DEFAULT 1,
  club INTEGER NOT NULL DEFAULT 0,
  sport INTEGER NOT NULL DEFAULT 0,
  homeroom INTEGER NOT NULL DEFAULT 0,
  career TEXT NOT NULL DEFAULT '',
  traits TEXT NOT NULL DEFAULT '',
  keywords TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 학생이 낸 자료(보고서·답변·직접 쓴 글)를 글자로 바꿔 저장한 것
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  area TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS sources_unit ON sources (student_id, area);

-- 학생 × 영역 하나의 작업: 단계별 결과, 두 초안, 점검, 완성본
CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  area TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT '',
  verdict TEXT NOT NULL DEFAULT '',
  verify_md TEXT NOT NULL DEFAULT '',
  factcheck_md TEXT NOT NULL DEFAULT '',
  card_md TEXT NOT NULL DEFAULT '',
  draft TEXT NOT NULL DEFAULT '',
  draft_alt TEXT NOT NULL DEFAULT '',
  draft_meta TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  check_json TEXT NOT NULL DEFAULT '',
  final_text TEXT NOT NULL DEFAULT '',
  final_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (student_id, area)
);

-- 영역별로 선생님이 더하는 작성 자료(학교 방침, 예시 문장 등)
CREATE TABLE IF NOT EXISTS area_notes (
  area TEXT PRIMARY KEY,
  body TEXT NOT NULL DEFAULT '',
  updated_at TEXT
);
