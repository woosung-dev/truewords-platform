import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// main 대비 새로 추가된 줄의 린트·타입 억제 주석을 막는다. 이미 있던 억제 주석은 보지 않는다.
// 기준점은 `git merge-base HEAD origin/main`(없으면 main)이고, 커밋 전 변경과 추적 안 된 새 파일도 본다.
const root = fileURLToPath(new URL("../../", import.meta.url));
export const SUPPRESSION =
  /biome-ignore|#\s*noqa\b|#\s*type:\s*ignore|#\s*pyright:\s*ignore|@ts-ignore|@ts-expect-error/;
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|css|jsonc?)$/;
// 이 검사와 테스트는 패턴 자체를 글자로 담고 있어 뺀다.
const SELF = /^tooling\/checks\/no-new-suppressions(?:\.test)?\.mjs$/;

function isTarget(file) {
  return CODE_FILE.test(file) && !SELF.test(file);
}

/** `git diff -U0` 출력에서 추가된 줄(+)의 억제 주석을 `파일:줄: 내용`으로 돌려준다. */
export function findAddedSuppressions(diff) {
  const found = [];
  let file = null;
  let line = 0;
  for (const text of diff.split("\n")) {
    if (text.startsWith("+++ ")) {
      file = text.startsWith("+++ b/") ? text.slice(6) : null;
    } else if (text.startsWith("@@")) {
      line = Number(/\+(\d+)/.exec(text)?.[1] ?? 0);
    } else if (text.startsWith("+")) {
      if (file && isTarget(file) && SUPPRESSION.test(text)) found.push(`${file}:${line}: ${text.slice(1).trim()}`);
      line += 1;
    }
  }
  return found;
}

/** 추적 안 된 새 파일은 모든 줄이 추가된 줄이다. */
export function findInNewFile(file, content) {
  if (!isTarget(file)) return [];
  return content.split("\n").flatMap((text, i) => (SUPPRESSION.test(text) ? [`${file}:${i + 1}: ${text.trim()}`] : []));
}

function git(...args) {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
}

function baseRef() {
  for (const ref of ["origin/main", "main"]) {
    try {
      return git("merge-base", "HEAD", ref).trim();
    } catch {
      // 다음 후보로 넘어간다.
    }
  }
  throw new Error("main 기준점을 찾지 못했다 (origin/main·main 없음)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = baseRef();
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
  const failures = [
    ...findAddedSuppressions(git("diff", "-U0", "--no-color", "--no-ext-diff", base)),
    ...untracked.flatMap((file) => findInNewFile(file, readFileSync(path.join(root, file), "utf8"))),
  ];
  if (failures.length) {
    console.error(
      `main 대비 새 억제 주석 ${failures.length}건 — 주석으로 덮지 말고 코드를 고친다(꼭 필요하면 사용자 승인):\n${failures.join("\n")}`,
    );
    process.exitCode = 1;
  } else console.log(`새 억제 주석 0건 (기준 ${base.slice(0, 8)})`);
}
