import { spawnSync } from "node:child_process";

import { sanitizeDiagnosticPath } from "./diagnostic-path-sanitizer.mjs";
import { SecurityGateError } from "./errors.mjs";
import { withoutGithubCredentials } from "./merge-evidence.mjs";

const MAX_BLOB_BYTES = 5 * 1024 * 1024;
const MAX_BATCH_OBJECTS = 512;
const SHA_PATTERN = /^[0-9a-f]{40}$/u;

/** Git 원문에는 민감한 경로가 섞일 수 있어 고정 오류만 반환한다. */
function invalidBatch() {
  return new SecurityGateError("GIT_READ_FAILED", "Git could not read a complete blob batch.");
}

/**
 * Git의 기본 batch 형식을 그대로 읽는다. 변환 필터와 replace 객체는 사용하지 않는다.
 * @param {string} rootDir 저장소 경로.
 * @param {string} mode 내부에서 지정하는 --batch 또는 --batch-check.
 * @param {{objectId:string}[]} entries 검증된 blob ID 목록. 경로는 Git 입력에 보내지 않는다.
 * @returns {Buffer} 최대 6MiB의 원본 출력. 자격 정보는 자식 프로세스 환경에서 제거한다.
 */
function runBatch(rootDir, mode, entries) {
  const result = spawnSync("git", ["--no-replace-objects", "cat-file", mode], {
    cwd: rootDir,
    input: `${entries.map(({ objectId }) => objectId).join("\n")}\n`,
    env: withoutGithubCredentials(process.env),
    maxBuffer: MAX_BLOB_BYTES + 1024 * 1024,
  });
  if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout)) throw invalidBatch();
  return result.stdout;
}

/**
 * 순서·ID·종류·크기를 엄격히 확인한다. missing/filtered 응답도 안전한 빈 결과로 취급하지 않는다.
 * @param {string} header Git이 보낸 한 줄.
 * @param {{objectId:string,path:string}} entry 요청한 객체와 오류 정화에만 쓰는 경로.
 * @returns {number} 검증된 0~5MiB 크기.
 */
function readSize(header, entry) {
  const match = /^([0-9a-f]{40}) blob (0|[1-9][0-9]*)$/u.exec(header);
  if (!match || match[1] !== entry.objectId) throw invalidBatch();
  const size = Number(match[2]);
  if (!Number.isSafeInteger(size) || size > MAX_BLOB_BYTES) {
    throw new SecurityGateError("BLOB_REVIEW_REQUIRED",
      `Changed file ${JSON.stringify(sanitizeDiagnosticPath(entry.path))} exceeds the 5 MiB automatic scan limit.`);
  }
  return size;
}

/**
 * 크기가 제한된 묶음의 실제 내용을 읽어 프레임 길이까지 확인한다.
 * @param {string} rootDir 저장소 경로.
 * @param {{objectId:string,path:string,size:number}[]} entries 총 본문 5MiB 이하의 객체.
 * @param {Map<string,Buffer>} contents 검증된 내용을 쌓는 결과 맵.
 */
function readContents(rootDir, entries, contents) {
  const output = runBatch(rootDir, "--batch", entries);
  let offset = 0;
  for (const entry of entries) {
    const newline = output.indexOf(10, offset);
    if (newline < offset || newline - offset > 80) throw invalidBatch();
    const size = readSize(output.subarray(offset, newline).toString("utf8"), entry);
    const start = newline + 1;
    const end = start + size;
    if (size !== entry.size || end >= output.length || output[end] !== 10) throw invalidBatch();
    // Copy the exact bytes: keeping a tiny slice must not retain a whole multi-MiB batch.
    contents.set(entry.objectId, Buffer.from(output.subarray(start, end)));
    offset = end + 1;
  }
  if (offset !== output.length) throw invalidBatch();
}

/**
 * 파일별 프로세스 2개 대신 제한된 묶음으로 크기→본문을 읽는다.
 * 전체 이력의 선택·경로 중복 제거는 호출자가 담당하며 이 함수는 입력 객체를 생략하지 않는다.
 * @param {string} rootDir Git 저장소 경로.
 * @param {{objectId:string,path:string}[]} entries 읽을 고유 blob 목록.
 * @returns {Map<string,Buffer>} 모든 요청 ID의 정확한 바이트. 하나라도 잘못되면 반환하지 않는다.
 */
export function readGitBlobBatch(rootDir, entries) {
  if (entries.some(({ objectId }) => !SHA_PATTERN.test(objectId))) throw invalidBatch();
  const contents = new Map();
  for (let offset = 0; offset < entries.length; offset += MAX_BATCH_OBJECTS) {
    const batch = entries.slice(offset, offset + MAX_BATCH_OBJECTS);
    const lines = runBatch(rootDir, "--batch-check", batch).toString("utf8").split("\n");
    if (lines.pop() !== "" || lines.length !== batch.length) throw invalidBatch();
    // Validate every size before asking Git to emit any content from this batch.
    const sized = batch.map((entry, index) => ({ ...entry, size: readSize(lines[index], entry) }));
    let pending = [], bytes = 0;
    for (const entry of sized) {
      if (pending.length > 0 && bytes + entry.size > MAX_BLOB_BYTES) {
        readContents(rootDir, pending, contents);
        pending = []; bytes = 0;
      }
      pending.push(entry); bytes += entry.size;
    }
    if (pending.length > 0) readContents(rootDir, pending, contents);
  }
  return contents;
}
