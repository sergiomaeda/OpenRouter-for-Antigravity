import * as path from 'path';

export function normalizePath(p: string): string {
  return path.normalize(p).toLowerCase().replace(/\\/g, '/');
}

export function extractFilePathArg(args: Record<string, unknown> | undefined): string {
  if (!args) return '';
  const val = args.filePath || args.relPath || args.file || args.path || args.targetFile || args.filename || args.fileName;
  return typeof val === 'string' ? val : '';
}

export function extractContentArg(args: Record<string, unknown> | undefined): string {
  if (!args) return '';
  const val = args.newContent || args.diff || args.content || args.code || args.text || args.fileContent;
  return typeof val === 'string' ? val : '';
}

export function extractCommandArg(args: Record<string, unknown> | undefined): string {
  if (!args) return '';
  const val = args.command || args.cmd || args.commandLine || args.script || args.exec;
  return typeof val === 'string' ? val : '';
}

export function extractExplanationArg(args: Record<string, unknown> | undefined): string {
  if (!args) return '';
  const val = args.explanation || args.rationale || args.reason || args.description || args.summary;
  return typeof val === 'string' ? val : '';
}

export function isPathInWorkspace(root: string, targetPath: string): { isInside: boolean; absPath: string; normRoot: string } {
  if (!targetPath || typeof targetPath !== 'string' || !targetPath.trim()) {
    return { isInside: false, absPath: '', normRoot: normalizePath(root || '') };
  }
  const absPath = path.isAbsolute(targetPath) ? path.normalize(targetPath) : path.resolve(root, targetPath);
  const normRoot = normalizePath(root);
  const normAbs = normalizePath(absPath);

  const isInside = normAbs === normRoot || normAbs.startsWith(normRoot.endsWith('/') ? normRoot : normRoot + '/');
  return { isInside, absPath, normRoot };
}
