package takeon

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
)

const (
	TickRate             = 10
	TickDT               = 1.0 / TickRate
	DriveSpeedMultiplier = 1.35
	snapshotVersion      = 1
)

// dirs: 0=SE(+x) 1=SW(+y) 2=NW(-x) 3=NE(-y).
var dirs = [4]Vec2{{1, 0}, {0, 1}, {-1, 0}, {0, -1}}

type Mining struct {
	Pos       Vec2    `json:"pos"`
	Remaining float64 `json:"remaining"`
	Total     float64 `json:"total"`
}

type Rover struct {
	Pos        Vec2               `json:"pos"`
	MoveFrom   *Vec2              `json:"moveFrom"`
	MoveT      float64            `json:"moveT"`
	Facing     int                `json:"facing"`
	Battery    float64            `json:"battery"`
	Fuel       float64            `json:"fuel"`
	Durability float64            `json:"durability"`
	Cargo      map[string]float64 `json:"cargo"`
	CargoUsed  float64            `json:"cargoUsed"`
	Mining     *Mining            `json:"mining"`
}

type Weather struct {
	Type      string  `json:"type"`
	Intensity float64 `json:"intensity"`
	Duration  float64 `json:"duration"`
	Remaining float64 `json:"remaining"`
	Pos       *Vec2   `json:"pos,omitempty"`
}

// Event mirrors the shape of TakeonKit's TakeonEvent (depositMined etc.),
// extended with the engine's lower-level moved/blocked/weather events.
type Event struct {
	Payload json.RawMessage `json:"payload,omitempty"`
	Kind    string          `json:"kind"`
	X       int             `json:"x,omitempty"`
	Y       int             `json:"y,omitempty"`
	Detail  string          `json:"detail,omitempty"`
	Amount  float64         `json:"amount,omitempty"`
}

// Game is the v0 core: one rover on one generated body.
type Game struct {
	hostData    *HostData
	partCatalog []Part
	structures  []*Structure
	photos      []Photo
	powered     map[string]bool
	launches    []Marker
	drillTimers map[string]int
	ruleCatalog *RuleCatalog
	baseStats   RoverStats
	mobility    int
	arm         int
	entitySeq   int

	body    *Body
	seed    int64
	world   *VoxelWorld
	stats   RoverStats
	spec    RoverSpec
	rover   Rover
	time    float64
	status  string
	weather *Weather
	landing Vec2
	anoms   []Anomaly

	weatherRng      *Mulberry32
	weatherCooldown float64
	impactTimer     float64
	devilDrift      [2]float64

	events []Event
	acc    float64

	mission     WorldState // mission/module hooks (runtime.go)
	missionDone bool
	mineOrder   *mineOrder // easy-mining autopilot (runtime.go) // fractional dt carried between Step calls

	caches []Vec2             // seeded drop-off caches (dropoff.go)
	banked map[string]float64 // cargo deposited into a cache, by resource
	// editsHash fingerprints the last host edit log applied, so an unchanged
	// map is not re-parsed on every tick.
	editsHash uint64
}

// NewGame generates the world for (bodyID, seed) and lands the default rover.
func NewGame(seed int64, bodyID string) (*Game, error) {
	g := &Game{}
	if err := g.LoadWorld(bodyID, seed); err != nil {
		return nil, err
	}
	return g, nil
}

// LoadWorld regenerates the world deterministically (TakeonEngine.loadWorld).
func (g *Game) LoadWorld(bodyID string, seed int64) error {
	body, err := GetBody(bodyID)
	if err != nil {
		return err
	}
	w, err := GenerateTerrain(body, seed)
	if err != nil {
		return err
	}
	*g = Game{body: body, seed: seed, world: w, spec: DefaultSpec(), status: "active"}
	g.anoms = GenerateAnomalies(body, w, seed)
	g.weatherRng = NewMulberry32(int64(uint32(int32(seed) ^ 0x77ea)))
	g.weatherCooldown = 20
	g.devilDrift = [2]float64{1, 0}
	g.landing = FindLandingSite(w)
	g.initMission()
	g.stats = ComputeStats(g.spec)
	g.baseStats = g.stats
	g.rover = Rover{
		Pos:        g.landing,
		Battery:    g.stats.BatteryCapacity,
		Fuel:       fmax(0, g.stats.FuelCapacity-body.DeltaV),
		Durability: g.stats.DurabilityMax,
		Cargo:      map[string]float64{},
	}
	return nil
}

func (g *Game) emit(e Event) {
	if e.Payload == nil {
		var payload any
		switch e.Kind {
		case "moved":
			payload = map[string]any{"pos": Vec2{e.X, e.Y}, "energyUsed": e.Amount}
		case "blocked", "roverLost":
			payload = map[string]any{"reason": e.Detail}
		case "cargoFull":
			payload = map[string]any{}
		case "meteorImpact":
			payload = map[string]any{"pos": Vec2{e.X, e.Y}, "distance": jsHypot(float64(e.X-g.rover.Pos.X), float64(e.Y-g.rover.Pos.Y))}
		case "weather":
			parts := strings.Split(e.Detail, ":")
			if len(parts) == 2 {
				intensity := 0.0
				if g.weather != nil {
					intensity = g.weather.Intensity
				}
				payload = map[string]any{"type": parts[0], "phase": parts[1], "intensity": intensity}
			}
		}
		if payload != nil {
			e.Payload, _ = json.Marshal(payload)
		}
	}
	g.events = append(g.events, e)
}

func (g *Game) daylight() float64 {
	if g.body.DayLength <= 0 {
		return 1
	}
	phase := math.Mod(g.time, g.body.DayLength) / g.body.DayLength
	switch {
	case phase < 0.5:
		return 1
	case phase < 0.6:
		return 1 - float64((phase-0.5)*10)
	case phase < 0.9:
		return 0
	}
	return float64((phase - 0.9) * 10)
}

func (g *Game) weatherSolarMult() float64 {
	w := g.weather
	if w == nil {
		return 1
	}
	switch w.Type {
	case "dust-storm":
		return 1 - float64(0.65*w.Intensity)
	case "cryo-fog":
		return 1 - float64(0.55*w.Intensity)
	case "dust-devil":
		if w.Pos != nil && jsHypot(float64(w.Pos.X-g.rover.Pos.X), float64(w.Pos.Y-g.rover.Pos.Y)) <= 4 {
			return 0.5
		}
	}
	return 1
}

func (g *Game) weatherMoveMult() float64 {
	if w := g.weather; w != nil && w.Type == "dust-storm" {
		return 1 + float64(0.3*w.Intensity)
	}
	return 1
}

var weatherDur = map[string][2]float64{
	"dust-devil": {28, 50}, "dust-storm": {45, 90}, "solar-storm": {30, 60},
	"meteor-shower": {18, 34}, "cryo-fog": {45, 95},
}

// StartWeather begins an event; negative intensity/duration mean "roll them".
func (g *Game) StartWeather(typ string, intensity, duration float64) error {
	dur, ok := weatherDur[typ]
	if !ok {
		return fmt.Errorf("takeon: unknown weather %q", typ)
	}
	i := intensity
	if i < 0 {
		i = 0.5 + float64(g.weatherRng.Next()*0.5)
	}
	d := duration
	if d < 0 {
		d = dur[0] + float64(g.weatherRng.Next()*(dur[1]-dur[0]))
	}
	w := &Weather{Type: typ, Intensity: i, Duration: d, Remaining: d}
	if typ == "dust-devil" {
		ang := float64(g.weatherRng.Next()*math.Pi) * 2
		dist := 8 + float64(g.weatherRng.Next()*6)
		w.Pos = &Vec2{
			int(jsRound(float64(g.rover.Pos.X) + float64(fcos(ang)*dist))),
			int(jsRound(float64(g.rover.Pos.Y) + float64(fsin(ang)*dist))),
		}
		g.devilDrift = [2]float64{-fcos(ang), -fsin(ang)}
	}
	g.weather = w
	g.impactTimer = 0
	g.emit(Event{Kind: "weather", Detail: typ + ":start"})
	return nil
}

func (g *Game) damage(amount float64, reason string) {
	if amount <= 0.01 {
		return
	}
	r := &g.rover
	r.Durability = fmax(0, r.Durability-amount)
	g.hostEvent("damaged", map[string]any{"amount": amount, "reason": reason})
	if r.Durability <= 0 {
		g.status = "lost"
		g.emit(Event{Kind: "roverLost", Detail: "Chassis destroyed."})
	}
}

func (g *Game) tickWeather() {
	r := &g.rover
	w := g.weather
	if w == nil {
		if g.weatherCooldown > 0 {
			g.weatherCooldown -= TickDT
			return
		}
		for _, e := range g.body.Weather {
			if g.weatherRng.Next() < float64(e.Rate*TickDT)/600 {
				_ = g.StartWeather(e.Type, -1, -1)
				return
			}
		}
		return
	}
	w.Remaining -= TickDT
	if w.Remaining <= 0 {
		g.emit(Event{Kind: "weather", Detail: w.Type + ":end"})
		g.weather = nil
		g.weatherCooldown = 15 + float64(g.weatherRng.Next()*30)
		return
	}
	switch w.Type {
	case "dust-devil":
		if w.Pos == nil {
			break
		}
		if g.weatherRng.Next() < 0.06 {
			a := float64(g.weatherRng.Next()*math.Pi) * 2
			g.devilDrift = [2]float64{fcos(a), fsin(a)}
		}
		if g.weatherRng.Next() < 0.35 {
			nx := w.Pos.X + int(jsRound(g.devilDrift[0]+(g.weatherRng.Next()-0.5)))
			ny := w.Pos.Y + int(jsRound(g.devilDrift[1]+(g.weatherRng.Next()-0.5)))
			if g.world.IsSolid(nx, ny) {
				w.Pos = &Vec2{nx, ny}
			}
		}
		if jsHypot(float64(w.Pos.X-r.Pos.X), float64(w.Pos.Y-r.Pos.Y)) <= 1.6 {
			g.damage(float64(0.35*w.Intensity), "storm")
		}
	case "solar-storm":
		r.Battery = fmax(0, r.Battery-float64(float64(float64(0.18*w.Intensity)*TickDT)*10))
	case "meteor-shower":
		g.impactTimer += TickDT
		interval := 2.6 - w.Intensity
		if g.impactTimer >= interval {
			g.impactTimer = 0
			ang := float64(g.weatherRng.Next()*math.Pi) * 2
			dist := 2 + float64(g.weatherRng.Next()*16)
			ix := int(jsRound(float64(r.Pos.X) + float64(fcos(ang)*dist)))
			iy := int(jsRound(float64(r.Pos.Y) + float64(fsin(ang)*dist)))
			if g.world.IsSolid(ix, iy) && !(ix == r.Pos.X && iy == r.Pos.Y) {
				if g.world.Height(ix, iy) > 1 {
					g.world.MineTop(ix, iy)
				}
				d := jsHypot(float64(ix-r.Pos.X), float64(iy-r.Pos.Y))
				g.emit(Event{Kind: "meteorImpact", X: ix, Y: iy})
				if d <= 2.5 {
					g.damage(4+float64(6*w.Intensity), "impact")
				}
			}
		}
	}
}

func (g *Game) addCargo(res string, amount float64) {
	r := &g.rover
	take := fmin(g.stats.CargoCapacity-r.CargoUsed, amount)
	if take <= 0 {
		g.emit(Event{Kind: "cargoFull"})
		return
	}
	r.Cargo[res] += take
	r.CargoUsed += take
}

// Tick advances one canonical 0.1 s step, including weather and outpost rules.
func (g *Game) Tick() {
	if g.status != "active" {
		return
	}
	g.autopilot()
	g.time += TickDT
	r := &g.rover
	daylight := g.daylight()
	g.tickWeather()
	g.computePower()
	alive := g.launches[:0]
	for _, marker := range g.launches {
		if g.time-marker.T < 3 {
			alive = append(alive, marker)
		}
	}
	g.launches = alive

	charge := g.stats.RtgRate + float64(float64(float64(g.stats.SolarRate*daylight)*g.body.SolarFlux)*g.weatherSolarMult())
	for _, s := range g.structures {
		if s.Type == "solar-array" && daylight > 0 && jsHypot(float64(s.Pos.X-r.Pos.X), float64(s.Pos.Y-r.Pos.Y)) <= 4 {
			charge += 5 * daylight * g.body.SolarFlux
		}
	}
	r.Battery = fmin(g.stats.BatteryCapacity, r.Battery+float64(charge*TickDT))

	if r.MoveFrom != nil {
		r.MoveT += float64(float64(g.stats.Speed*DriveSpeedMultiplier) * TickDT)
		if r.MoveT >= 1 {
			r.MoveT = 0
			r.MoveFrom = nil
			g.onArrive()
			g.collectDrills()
		}
	}

	if r.Mining != nil {
		r.Mining.Remaining -= float64(float64(g.stats.MiningPower*TickDT) * TickRate)
		if r.Mining.Remaining <= 0 {
			pos := r.Mining.Pos
			r.Mining = nil
			if mat, ok := g.world.MineTop(pos.X, pos.Y); ok {
				def := g.material(mat)
				var resource any
				if def.Resource != "" {
					resource = def.Resource
				}
				g.hostEvent("mined", map[string]any{"pos": pos, "resource": resource, "amount": def.Amount})
				if def.Resource != "" {
					g.addCargo(def.Resource, def.Amount)
					g.emit(Event{Kind: "depositMined", X: pos.X, Y: pos.Y, Detail: def.Resource, Amount: def.Amount})
					g.onMined(def.Amount)
				}
			}
		}
	}

	g.tickStructures()
	if r.Battery <= 0.01 && g.stats.RtgRate == 0 && g.stats.SolarRate == 0 {
		g.status = "lost"
		g.emit(Event{Kind: "roverLost", Detail: "Battery depleted with no way to recharge."})
	}
	g.hostEvent("tick", map[string]any{"time": g.time, "daylight": daylight})
}

// Move starts a one-tile move in direction 0..3; false if blocked.
func (g *Game) Move(dir int) bool {
	r := &g.rover
	if g.status != "active" || dir < 0 || dir > 3 {
		return false
	}
	r.Facing = dir
	if r.MoveFrom != nil || r.Mining != nil {
		g.emit(Event{Kind: "blocked", Detail: "busy"})
		return false
	}
	d := dirs[dir]
	nx, ny := r.Pos.X+d.X, r.Pos.Y+d.Y
	if !g.world.InBounds(nx, ny) || !g.world.IsSolid(nx, ny) {
		g.emit(Event{Kind: "blocked", Detail: "edge"})
		return false
	}
	step := g.world.Step(r.Pos.X, r.Pos.Y, nx, ny)
	if step > g.stats.MaxClimb {
		g.emit(Event{Kind: "blocked", Detail: "cliff"})
		return false
	}
	slope := 1 + float64(fmax(0, step)*0.5)
	// Per-tile friction: the destination column's surface material sets rolling
	// resistance (see frictionForDensity).
	friction := g.FrictionAt(nx, ny)
	cost := float64(float64(g.stats.MoveEnergy*slope) * g.weatherMoveMult() * friction)
	if r.Battery < cost {
		g.hostEvent("batteryEmpty", map[string]any{})
		g.emit(Event{Kind: "blocked", Detail: "battery"})
		return false
	}
	r.Battery -= cost
	if step < -g.stats.MaxClimb {
		fall := -step - g.stats.MaxClimb
		g.damage(float64(float64(fall*g.body.Gravity)*(1.6-g.stats.Grip)), "fall")
	} else if math.Abs(step) >= 1 {
		g.damage(float64(0.4*(1-g.stats.Grip)), "terrain")
	}
	from := r.Pos
	r.MoveFrom = &from
	r.Pos = Vec2{nx, ny}
	r.MoveT = 0
	g.emit(Event{Kind: "moved", X: nx, Y: ny, Amount: cost})
	return true
}

// FrictionAt is the rolling resistance of one tile, from the density of the
// material on its surface: 0.8 for fine dust, up to 1.45 for dense ore.
// surfaceFriction() in packages/engine mirrors this for hosts and the UI.
func (g *Game) FrictionAt(x, y int) float64 {
	h := g.world.Height(x, y)
	if h < 0 {
		return 1
	}
	id := g.world.Get(x, y, h)
	if g.hostData == nil {
		return frictionForMaterial(id)
	}
	return frictionForDensity(g.material(id).Density)
}

// Drill begins mining the top voxel of the tile the rover faces (the engine's mine()).
func (g *Game) Drill() bool {
	r := &g.rover
	if g.status != "active" || r.MoveFrom != nil || r.Mining != nil || g.stats.MiningPower <= 0 {
		return false
	}
	d := dirs[r.Facing]
	tx, ty := r.Pos.X+d.X, r.Pos.Y+d.Y
	if !g.world.IsSolid(tx, ty) {
		return false
	}
	h := g.world.Height(tx, ty)
	if h <= 0 {
		return false
	}
	if float64(h-g.world.Height(r.Pos.X, r.Pos.Y)) > g.stats.MaxClimb+2 {
		return false
	}
	if r.CargoUsed >= g.stats.CargoCapacity {
		g.emit(Event{Kind: "cargoFull"})
		return false
	}
	hardness := g.material(g.world.Get(tx, ty, h)).Hardness
	if r.Battery < g.stats.MiningEnergy {
		g.emit(Event{Kind: "blocked", Detail: "battery"})
		return false
	}
	r.Battery -= g.stats.MiningEnergy
	r.Mining = &Mining{Pos: Vec2{tx, ty}, Remaining: hardness, Total: hardness}
	g.hostEvent("miningStarted", map[string]any{"pos": Vec2{tx, ty}, "total": hardness})
	return true
}

// Order is the single host-facing command entry: kind "move" (arg = dir 0..3)
// or "drill" (arg ignored). Build/craft use Command with a string argument.
func (g *Game) Order(kind string, arg int) (bool, error) {
	switch kind {
	case "move":
		return g.Move(arg), nil
	case "drill":
		return g.Drill(), nil
	case "mine":
		// arg packs the target tile: x | y<<16.
		return g.OrderMine(arg&0xffff, arg>>16), nil
	case "cancel":
		g.mineOrder = nil
		return true, nil
	case "bank":
		return g.Bank(), nil
	case "scan":
		return len(g.Scan()) > 0, nil
	case "photo":
		return g.Photo() != nil, nil
	case "launch":
		return g.LaunchCargo(), nil
	case "deposit":
		return g.Deposit() > 0, nil
	case "upgrade":
		return g.UpgradeMobility(), nil
	case "placeBlock":
		return g.PlaceBlock(), nil
	case "repair":
		return g.Repair(), nil
	case "build", "craft":
		return false, fmt.Errorf("%w: order %q", ErrUnsupported, kind)
	}
	return false, fmt.Errorf("takeon: unknown order %q", kind)
}

// Step advances by dt seconds in fixed ticks (TakeonEngine.step) and returns
// the events raised, JSON-encoded.
func (g *Game) Step(dt float64) (string, error) {
	if math.IsNaN(dt) || math.IsInf(dt, 0) || dt < 0 || dt > 60 {
		return "", fmt.Errorf("takeon: dt must be finite and between 0 and 60 seconds")
	}
	g.acc += dt
	for g.acc >= TickDT-1e-9 {
		g.acc -= TickDT
		g.Tick()
	}
	return g.DrainEvents()
}

// DrainEvents returns and clears the pending events as a JSON array.
func (g *Game) DrainEvents() (string, error) {
	ev := g.events
	if ev == nil {
		ev = []Event{}
	}
	g.events = nil
	b, err := json.Marshal(ev)
	return string(b), err
}

// State is a read-only JSON view used by the parity tests and hosts.
type State struct {
	Structures []*Structure `json:"structures,omitempty"`
	Photos     []Photo      `json:"photos,omitempty"`

	Time      float64        `json:"time"`
	Rover     Rover          `json:"rover"`
	Edits     map[string]int `json:"edits"`
	Status    string         `json:"status"`
	Weather   *Weather       `json:"weather"`
	Landing   Vec2           `json:"landing"`
	Stats     RoverStats     `json:"stats"`
	Anomalies []Anomaly      `json:"anomalies"`
	Mission   WorldState     `json:"mission"`
	// Omitted when empty so worlds with no drop-off keep the golden state shape.
	Caches []Vec2             `json:"caches,omitempty"`
	Banked map[string]float64 `json:"banked,omitempty"`
}

func (g *Game) State() State {
	return State{Structures: g.structures, Photos: g.photos, Time: g.time, Rover: g.rover, Edits: g.world.Edits, Status: g.status, Weather: g.weather, Landing: g.landing, Stats: g.stats, Anomalies: g.anoms, Mission: g.mission, Caches: g.caches, Banked: g.banked}
}

type snapshotDoc struct {
	Config      *HostData      `json:"config,omitempty"`
	Stats       *RoverStats    `json:"stats,omitempty"`
	Structures  []*Structure   `json:"structures,omitempty"`
	Photos      []Photo        `json:"photos,omitempty"`
	DrillTimers map[string]int `json:"drillTimers,omitempty"`
	Mobility    int            `json:"mobility,omitempty"`
	Arm         int            `json:"arm,omitempty"`
	EntitySeq   int            `json:"entitySeq,omitempty"`

	V               int                `json:"v"`
	BodyID          string             `json:"bodyId"`
	Seed            int64              `json:"seed"`
	Time            float64            `json:"time"`
	Status          string             `json:"status"`
	Rover           Rover              `json:"rover"`
	Edits           map[string]int     `json:"edits"`
	Weather         *Weather           `json:"weather"`
	WeatherRng      uint32             `json:"weatherRng"`
	WeatherCooldown float64            `json:"weatherCooldown"`
	ImpactTimer     float64            `json:"impactTimer"`
	DevilDrift      [2]float64         `json:"devilDrift"`
	Anomalies       []Anomaly          `json:"anomalies"`
	Acc             float64            `json:"acc"`
	Mission         *WorldState        `json:"mission,omitempty"`
	MissionDone     bool               `json:"missionDone,omitempty"`
	Caches          []Vec2             `json:"caches,omitempty"`
	Banked          map[string]float64 `json:"banked,omitempty"`
}

// Snapshot serialises the mission. Unlike the TS MissionState it also carries
// the weather RNG state, so restore + continue is bit-identical to an
// uninterrupted run.
func (g *Game) Snapshot() ([]byte, error) {
	return json.Marshal(snapshotDoc{
		Config: g.hostData, Stats: &g.stats,
		Structures: g.structures, Photos: g.photos, DrillTimers: g.drillTimers, Mobility: g.mobility, Arm: g.arm, EntitySeq: g.entitySeq,
		V: snapshotVersion, BodyID: g.body.ID, Seed: g.seed, Time: g.time, Status: g.status,
		Rover: g.rover, Edits: g.world.Edits, Weather: g.weather, WeatherRng: g.weatherRng.a,
		WeatherCooldown: g.weatherCooldown, ImpactTimer: g.impactTimer, DevilDrift: g.devilDrift,
		Anomalies: g.anoms, Acc: g.acc, Mission: &g.mission, MissionDone: g.missionDone,
		Caches: g.caches, Banked: g.banked,
	})
}

// Restore regenerates the world from (body, seed), then re-applies the edits and state.
func (g *Game) Restore(b []byte) error {
	var s snapshotDoc
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	if s.V != snapshotVersion {
		return errors.New("takeon: unsupported snapshot version")
	}
	if s.Config != nil {
		restored, err := NewConfiguredGame(s.Seed, *s.Config)
		if err != nil {
			return err
		}
		*g = *restored
	} else if err := g.LoadWorld(s.BodyID, s.Seed); err != nil {
		return err
	}
	if s.Stats != nil {
		g.stats = *s.Stats
	}
	g.structures, g.photos, g.drillTimers, g.mobility, g.entitySeq = s.Structures, s.Photos, s.DrillTimers, s.Mobility, s.EntitySeq
	g.arm = s.Arm
	g.world.applyEdits(s.Edits)
	g.time, g.status, g.rover, g.weather = s.Time, s.Status, s.Rover, s.Weather
	if g.rover.Cargo == nil {
		g.rover.Cargo = map[string]float64{}
	}
	g.weatherRng.a = s.WeatherRng
	g.weatherCooldown, g.impactTimer, g.devilDrift, g.acc = s.WeatherCooldown, s.ImpactTimer, s.DevilDrift, s.Acc
	if s.Anomalies != nil {
		g.anoms = s.Anomalies
	}
	if s.Mission != nil {
		g.mission, g.missionDone = *s.Mission, s.MissionDone
	}
	g.caches, g.banked = s.Caches, s.Banked
	return nil
}
