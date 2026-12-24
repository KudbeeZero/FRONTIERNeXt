/** Match the filename order used by every local/development migration runner. */
export function orderedMigrationNames(filenames: readonly string[]): string[] {
  return filenames.filter(name => name.endsWith(".sql")).slice().sort();
}
