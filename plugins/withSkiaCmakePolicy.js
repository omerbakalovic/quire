const { withProjectBuildGradle } = require("expo/config-plugins");

const MARKER = "// quire: Skia compatibility with CMake 4";
const LEGACY_SELECTOR = 'subproject.name == "react-native-skia"';
// Expo autolinking retains the npm scope in its Gradle project name.
const SELECTOR = '["shopify_react-native-skia", "react-native-skia"].contains(subproject.name)';
const POLICY = `
${MARKER}
// Skia 2.14.0 requests CMake 3.4.1 policy compatibility. CMake 4 removes
// compatibility below 3.5. Scope the override to Skia, including reconfigure
// of existing .cxx trees, without editing node_modules or choosing an SDK path.
subprojects { subproject ->
    subproject.plugins.withId("com.android.library") {
        if (${SELECTOR}) {
            subproject.android.defaultConfig.externalNativeBuild.cmake.arguments.add("-DCMAKE_POLICY_VERSION_MINIMUM=3.5")
        }
    }
}
`;

function applySkiaCmakePolicy(contents) {
  return contents.includes(MARKER)
    ? contents.replace(LEGACY_SELECTOR, SELECTOR)
    : `${contents.trimEnd()}\n${POLICY}`;
}

/** Survives Expo prebuild for both debug and release builds. */
function withSkiaCmakePolicy(config) {
  return withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") {
      throw new Error("withSkiaCmakePolicy requires a Groovy project build.gradle");
    }
    cfg.modResults.contents = applySkiaCmakePolicy(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withSkiaCmakePolicy;
module.exports.applySkiaCmakePolicy = applySkiaCmakePolicy;
