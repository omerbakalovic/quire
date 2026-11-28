const assert = require("node:assert/strict");
const { test } = require("node:test");
const withSkiaCmakePolicy = require("./withSkiaCmakePolicy");

test("Skia policy survives repeated prebuild without changing other project configuration", () => {
  const original = 'buildscript { repositories { google() } }\r\napply plugin: "expo-root-project"\r\n';
  const once = withSkiaCmakePolicy.applySkiaCmakePolicy(original);
  assert.ok(once.startsWith(original.trimEnd()));
  assert.match(once, /\["shopify_react-native-skia", "react-native-skia"\]\.contains\(subproject\.name\)/);
  assert.match(once, /arguments\.add\("-DCMAKE_POLICY_VERSION_MINIMUM=3\.5"\)/);
  assert.equal(withSkiaCmakePolicy.applySkiaCmakePolicy(once), once);
});

test("prebuild upgrades the previously generated unscoped Skia selector", () => {
  const prefix = 'apply plugin: "expo-root-project"\n';
  const current = withSkiaCmakePolicy.applySkiaCmakePolicy(prefix);
  const old = current.replace(
    '["shopify_react-native-skia", "react-native-skia"].contains(subproject.name)',
    'subproject.name == "react-native-skia"',
  );
  assert.notEqual(old, current);
  assert.equal(withSkiaCmakePolicy.applySkiaCmakePolicy(old), current);
  assert.equal(withSkiaCmakePolicy.applySkiaCmakePolicy(current), current);
});

test("Expo mod writes the policy to the project Gradle file and rejects unsupported syntax", async () => {
  const config = withSkiaCmakePolicy({ name: "Quire", slug: "quire" });
  const run = (language) => config.mods.android.projectBuildGradle({
    ...config,
    modResults: { language, contents: 'apply plugin: "expo-root-project"\n' },
    modRequest: { platform: "android", modName: "projectBuildGradle", introspect: false },
  });
  const result = await run("groovy");
  assert.match(result.modResults.contents, /CMAKE_POLICY_VERSION_MINIMUM/);
  await assert.rejects(() => run("kotlin"), /requires a Groovy/);
});
