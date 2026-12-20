/* Compatibility entry point for the variant catalog migration.
 * Delegates to migrateCatalog so legacy products become color variants
 * plus purchasable size entries. Usage: npm run migrate:variants [-- --apply].
 */
require("./migrateCatalog");
