import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { directory, repository, revision, sourcePath } from './manifest.mjs';

export function git(cwd, args) {
  // Why: 从 Git 钩子调用时也只能操作临时仓库，避免继承工作区的索引与对象目录。
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' };
  for (const key of [
    'GIT_DIR',
    'GIT_COMMON_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  ])
    delete env[key];
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 90000,
    env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error('git ' + args[0] + ' 失败：' + (result.stderr.trim() || result.signal || result.status));
  return result.stdout;
}

// Why: 只读 Git 对象，不检出或执行上游代码。一次获取目标与混合基线，避免分支在检查期间移动。
export function fetchUpstream(tmp, lock, ref, url = repository) {
  const repo = join(tmp, 'source.git');
  git(tmp, ['init', '--quiet', '--bare', repo]);
  const bases = new Set([lock.revision, ...Object.values(lock.files).map((f) => f.revision)]);
  const target = ref === undefined ? 'HEAD' : revision(ref);
  git(repo, ['fetch', '--quiet', '--no-tags', '--filter=blob:limit=1m', url, ...new Set([target, ...bases])]);
  const commit = revision(git(repo, ['rev-parse', 'FETCH_HEAD^{commit}']).trim());
  if (ref !== undefined && ref !== commit) throw new Error('上游提交与 --ref 不一致');
  for (const base of bases) {
    if (git(repo, ['merge-base', base, commit]).trim() !== base)
      throw new Error('目标必须包含已锁定的上游历史，拒绝回退 ' + base);
  }
  const tree = new Map();
  for (const line of git(repo, ['ls-tree', '-rz', commit, '--', directory, 'LICENSE']).split('\0').filter(Boolean)) {
    const [meta, path] = line.split('\t');
    if (path !== 'LICENSE' && !/\.tsx?$/.test(path)) continue;
    if (!meta.startsWith('100644 blob ')) throw new Error('上游文件类型异常 ' + path);
    const file = path === 'LICENSE' ? path : sourcePath(path.slice(directory.length + 1));
    tree.set(file, meta.split(' ')[2]);
  }
  const cache = new Map();
  function read(file, sha = commit) {
    const path = file === 'LICENSE' ? file : directory + '/' + file;
    const id = sha === commit ? tree.get(file) : sha + ':' + path;
    if (!id) return null;
    if (!cache.has(id)) {
      const text = git(repo, ['cat-file', 'blob', id]);
      if (!text.trim() || text.includes('\0') || text.includes('\uFFFD')) throw new Error('上游文本异常 ' + file);
      cache.set(id, text);
    }
    return cache.get(id);
  }
  function dependencies(sha) {
    return JSON.parse(git(repo, ['show', sha + ':package.json'])).dependencies ?? {};
  }
  return { commit, tree, read, previous: dependencies(lock.revision), current: dependencies(commit) };
}
