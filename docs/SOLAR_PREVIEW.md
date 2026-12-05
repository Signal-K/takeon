# Takeon solar preview modules

Solar catalog and preview consumers can import a small boundary without loading
rover simulation, UI, terrain rendering, or bundled planetary imagery.

## JavaScript and WebAssembly

Install `@takeon/solar-preview`. It provides `loadSolarRuntime()` and a JSON
transport for solar profiles, samples, patches, landing previews, and orbital
previews. Browser hosts can serve `solar.wasm` and `wasm_exec.js` from their own
origin. The package does not import `@takeon/engine`.

## Swift and Apple platforms

Build the independent framework with:

```sh
bash go/scripts/build.sh ios-solar
```

This writes `go/dist/TakeonSolar.xcframework`. Add that framework to a Swift
app and import `TakeonSolar`. Its `GoSolarCall(_ request: String) -> String` function uses the same
versioned JSON request and response envelope as the JavaScript package. The framework includes only the solar bridge, with the
`engine_minimal` Go build tag; the full rover framework remains available as
`Takeon.xcframework`.

Both packages use the same Go solar sampler. They expose generated data only;
host apps remain responsible for drawing maps and globes.
