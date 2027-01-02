package takeon

const ProtocolVersion = 1

// Set from the same canonical source digest for WASM, xcframework and AAR builds.
var CoreSourceHash = "development"

type RuntimeCapabilities struct {
	SourceHash            string   `json:"sourceHash"`
	AuthoringVersion      int      `json:"authoringVersion"`
	SharedContractVersion int      `json:"sharedContractVersion"`
	ProtocolVersion       int      `json:"protocolVersion"`
	Commands              []string `json:"commands"`
	Orders                []string `json:"orders"`
	Unsupported           []string `json:"unsupported"`
	SnapshotFormat        string   `json:"snapshotFormat"`
}

func Capabilities() RuntimeCapabilities {
	return RuntimeCapabilities{SourceHash: CoreSourceHash, ProtocolVersion: ProtocolVersion, SharedContractVersion: SharedContractVersion, AuthoringVersion: 1, Commands: []string{"build", "craft", "scan", "photo", "rotateStructure", "demolish", "upgradeStructure", "upgradeMobility", "upgradeArm"}, Orders: []string{"move", "drill", "mine", "cancel", "scan", "photo", "launch", "deposit", "upgrade", "placeBlock", "repair"}, Unsupported: []string{}, SnapshotFormat: "takeon-go/v1"}
}
