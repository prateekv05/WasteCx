// Placeholder for pnpm scripts whose implementation lands in a later prompt.
// Exits non-zero so nothing mistakes a stub for a successful run.
const [name, prompt] = process.argv.slice(2);
console.error(`"${name}" is not implemented yet (planned in prompt ${prompt}).`);
process.exit(1);
