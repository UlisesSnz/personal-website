const root = new URL('./node_modules/', import.meta.url).href;

for (const name of ['@sanity/client', '@sanity/functions', 'unpdf']) {
  if (!import.meta.resolve(name).startsWith(root)) {
    throw new Error(`La dependencia ${name} debe estar instalada dentro de index-resume.`);
  }
}
