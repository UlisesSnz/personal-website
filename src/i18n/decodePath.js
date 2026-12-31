export function decodePath(pathname) {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
}
