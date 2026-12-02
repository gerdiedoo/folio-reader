# Local Android build helper

Both APK workflows install this isolated tool with `npm ci` and use Expo's
`EAS_LOCAL_BUILD_PLUGIN_PATH` hook. Its version matches the pinned EAS CLI.
These dependencies are build tools and do not enter the app's dependency tree.

On 2 December 2026, an unpinned helper install failed because a transitive Babel
release requested unpublished `@babel/code-frame@^7.29.17` and
`@babel/helper-compilation-targets@^7.29.17`. The Babel overrides match versions
already locked in the application. The helper's own lockfile keeps subsequent
builds reproducible. Update and verify this tool alongside the EAS CLI, then
remove overrides when upstream dependency resolution is complete.
