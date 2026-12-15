package prefs

import (
	"encoding/json"
	"errors"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"notefloat/internal/store"
)

// settingsFile is where the app keeps the user's choices. It sits in the default
// user data directory whatever NotesDir says, so that the setting that moves the
// data cannot move itself away with it.
const settingsFile = "settings.json"

// Settings is what the user can change. It crosses to the page as it is.
type Settings struct {
	OpenAtLogin bool `json:"openAtLogin"`
	// notesDir is where the notes live; empty means the default user data
	// directory.
	NotesDir string `json:"notesDir"`
	// Shortcuts holds every action, the ones left at their default included.
	Shortcuts map[string]string `json:"shortcuts"`
	// Opacity of the panel, between 0.4 and 1.
	Opacity float64 `json:"opacity"`
	// SidebarHidden remembers the sidebar closed.
	SidebarHidden bool `json:"sidebarHidden"`
	// SidebarWidth is how wide the sidebar was dragged, in pixels; the page
	// keeps it between sidebarWidthMin and sidebarWidthMax as well, for a
	// window narrow enough that the maximum would leave the note no room.
	SidebarWidth int `json:"sidebarWidth"`
	// FoldLines is how many rows of a folded block stay on screen. The page
	// draws a folded block as the note's own text cut at that height, so the
	// number holds whatever the note wraps to.
	FoldLines int `json:"foldLines"`
	// CompactMode remembers whether the panel is in its compact floating-note
	// frame or its regular frame.
	CompactMode bool `json:"compactMode,omitempty"`
	// NormalBounds remembers the panel's position and size in regular mode.
	NormalBounds *WindowBounds `json:"normalBounds,omitempty"`
	// CompactBounds remembers the panel's position and size in compact mode.
	CompactBounds *WindowBounds `json:"compactBounds,omitempty"`
}

// The sidebar the user can drag wider or narrower: narrow enough that it can be
// folded away to its edge, wide enough to read a note's name without hovering it.
const (
	sidebarWidthMin     = 50
	sidebarWidthMax     = 360
	sidebarWidthDefault = 200
)

// The lines of a folded block the user can keep in view: one leaves the block's
// first line, twelve still save the height of a long block.
const (
	foldLinesMin     = 1
	foldLinesMax     = 12
	foldLinesDefault = 4
)

// DefaultSettings is the state of an install the user has not changed.
func DefaultSettings() Settings {
	shortcuts := make(map[string]string, len(shortcutDefs))
	for _, def := range shortcutDefs {
		shortcuts[def.Action] = def.Default
	}
	// The panel floats, so that it shows over the app the user is in; see
	// newPanel in main.go.
	return Settings{Shortcuts: shortcuts, Opacity: 1, SidebarWidth: sidebarWidthDefault, FoldLines: foldLinesDefault}
}

// Preferences is the store of Settings, and applies the ones that reach past the
// page: the login item, the global shortcut, the panel's opacity, and the
// directory the notes live in.
type Preferences struct {
	mu       sync.Mutex
	settings Settings
	loaded   bool
	// applyGlobal puts the global shortcut in place of the one registered now,
	// and leaves the old one in place when it fails. main sets it once the panel
	// exists.
	applyGlobal func(accel string) error
	// panel is the notes window; main sets it once it exists.
	panel *mygo.Window
	// notes is the store whose library is read from the data directory: the
	// settings that move the directory have to make it read again.
	notes *store.Notes
	// Window bounds persistence state guarded by mu; see window.go.
	boundsReady   bool
	suppressUntil time.Time
	boundsTimer   *time.Timer
	boundsDirty   bool
}

func New(notes *store.Notes) *Preferences {
	return &Preferences{settings: DefaultSettings(), notes: notes}
}

// settingsPath is where settings.json lives, which is the default user data
// directory even while the notes live somewhere else.
func settingsPath() (string, error) {
	appData, err := mygo.App.Path(mygo.PathAppData)
	if err != nil {
		return "", err
	}
	return filepath.Join(appData, mygo.App.Name(), settingsFile), nil
}

// startup reads settings.json, or starts from the defaults. It is called before
// the app is ready, so that the notes directory is known before the first note is
// read.
func (p *Preferences) startup() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.load()
}

// notesDir is where the notes live, empty when it is the default one.
func (p *Preferences) notesDir() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.settings.NotesDir
}

// accel is the accelerator bound to action now.
func (p *Preferences) accel(action string) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.settings.Shortcuts[action]
}

// useWindow gives Preferences the panel it sets the opacity and bounds of.
func (p *Preferences) useWindow(panel *mygo.Window) {
	p.mu.Lock()
	p.panel = panel
	p.mu.Unlock()
	p.attachWindow(panel)
}

// useGlobal gives Preferences the way to register the global shortcut.
func (p *Preferences) useGlobal(fn func(string) error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.applyGlobal = fn
}

func (p *Preferences) load() error {
	if p.loaded {
		return nil
	}
	p.loaded = true
	path, err := settingsPath()
	if err != nil {
		return err
	}
	body, err := os.ReadFile(path)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("reading %s: %v", settingsFile, err)
		}
		return nil
	}
	var stored Settings
	if err := json.Unmarshal(body, &stored); err != nil {
		log.Printf("reading %s: %v, starting from the defaults", settingsFile, err)
		return nil
	}
	p.settings = mergeSettings(DefaultSettings(), stored)
	return nil
}

// mergeSettings lays a stored Settings over the defaults, so that a shortcut
// added by a later version and a field a version did not write still have their
// default.
func mergeSettings(defaults, stored Settings) Settings {
	merged := defaults
	merged.OpenAtLogin = stored.OpenAtLogin
	merged.NotesDir = stored.NotesDir
	if stored.Opacity > 0 {
		merged.Opacity = min(max(stored.Opacity, 0.4), 1)
	}
	merged.SidebarHidden = stored.SidebarHidden
	if stored.SidebarWidth != 0 {
		merged.SidebarWidth = min(max(stored.SidebarWidth, sidebarWidthMin), sidebarWidthMax)
	}
	if stored.FoldLines != 0 {
		merged.FoldLines = min(max(stored.FoldLines, foldLinesMin), foldLinesMax)
	}
	merged.CompactMode = stored.CompactMode
	merged.NormalBounds = cloneBounds(stored.NormalBounds)
	merged.CompactBounds = cloneBounds(stored.CompactBounds)
	for action, accel := range stored.Shortcuts {
		// A shortcut of an action a version dropped stays out, so that the page
		// binds nothing it cannot run.
		if _, known := shortcutDef(action); !known {
			continue
		}
		if strings.TrimSpace(accel) != "" {
			merged.Shortcuts[action] = accel
		}
	}
	freeDefaultKeys(&merged)
	return merged
}

// freeDefaultKeys resolves collisions where two actions end up holding the
// same key after an upgrade adds a new default shortcut. A user-rebound key
// that no other action holds is kept as-is, even if it happens to match another
// action's built-in default.
func freeDefaultKeys(settings *Settings) {
	for range len(shortcutDefs) {
		holders := make(map[string][]string, len(settings.Shortcuts))
		for action, accel := range settings.Shortcuts {
			key := shortcutKey(accel)
			if key == "" {
				continue
			}
			holders[key] = append(holders[key], action)
		}
		changed := false
		for _, actions := range holders {
			if len(actions) <= 1 {
				continue
			}
			for _, action := range actions {
				def, known := shortcutDef(action)
				if !known || shortcutKey(settings.Shortcuts[action]) == shortcutKey(def.Default) {
					continue
				}
				settings.Shortcuts[action] = def.Default
				changed = true
			}
		}
		if !changed {
			return
		}
	}
}

// shortcutKey puts an accelerator in the shape two of them compare in.
func shortcutKey(accel string) string {
	return strings.ToUpper(strings.Join(strings.Fields(accel), ""))
}

func (p *Preferences) save() error {
	path, err := settingsPath()
	if err != nil {
		return err
	}
	body, err := json.MarshalIndent(p.settings, "", "  ")
	if err != nil {
		return err
	}
	return store.WriteFileAtomic(path, body)
}

// apply puts the settings that live outside the page in place. main calls it once
// the panel exists.
func (p *Preferences) apply() {
	p.mu.Lock()
	settings := p.settings
	panel := p.panel
	p.mu.Unlock()
	if panel != nil {
		panel.SetOpacity(settings.Opacity)
	}
}

// Get returns the settings in force.
func (p *Preferences) Get() (Settings, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.load(); err != nil {
		return Settings{}, err
	}
	settings := p.settings
	settings.NormalBounds = cloneBounds(p.settings.NormalBounds)
	settings.CompactBounds = cloneBounds(p.settings.CompactBounds)
	settings.Shortcuts = make(map[string]string, len(p.settings.Shortcuts))
	for action, accel := range p.settings.Shortcuts {
		settings.Shortcuts[action] = accel
	}
	// The login item is the system's to keep, and can be turned off in System
	// Settings behind the app's back.
	settings.OpenAtLogin = mygo.App.OpenAtLogin()
	return settings, nil
}

// SetOpenAtLogin starts the app at login, or stops it from doing so.
func (p *Preferences) SetOpenAtLogin(open bool) error {
	if err := mygo.App.SetOpenAtLogin(open); err != nil {
		return err
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.load(); err != nil {
		return err
	}
	p.settings.OpenAtLogin = open
	return p.save()
}

// SetOpacity sets how see-through the panel is, and remembers it.
func (p *Preferences) SetOpacity(opacity float64) error {
	opacity = min(max(opacity, 0.4), 1)
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.load(); err != nil {
		return err
	}
	panel := p.panel
	p.settings.Opacity = opacity
	if panel != nil {
		panel.SetOpacity(opacity)
	}
	return p.save()
}

// SetSidebarHidden remembers the sidebar closed, so that the panel opens the same
// way it was left.
func (p *Preferences) SetSidebarHidden(hidden bool) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.load(); err != nil {
		return err
	}
	if p.settings.SidebarHidden == hidden {
		return nil
	}
	p.settings.SidebarHidden = hidden
	return p.save()
}

// SetSidebarWidth remembers how wide the sidebar was dragged.
func (p *Preferences) SetSidebarWidth(width int) error {
	width = min(max(width, sidebarWidthMin), sidebarWidthMax)
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.load(); err != nil {
		return err
	}
	if p.settings.SidebarWidth == width {
		return nil
	}
	p.settings.SidebarWidth = width
	return p.save()
}

// SetFoldLines remembers how many lines of a folded block stay on screen.
func (p *Preferences) SetFoldLines(lines int) error {
	lines = min(max(lines, foldLinesMin), foldLinesMax)
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.load(); err != nil {
		return err
	}
	if p.settings.FoldLines == lines {
		return nil
	}
	p.settings.FoldLines = lines
	return p.save()
}

// AppInfo names the app for the settings page's About section.
type AppInfo struct {
	Name    string `json:"name"`
	Version string `json:"version"`
	DataDir string `json:"dataDir"`
}

// About returns the app's name, version and where it keeps the notes.
func (p *Preferences) About() (AppInfo, error) {
	root, err := store.AppRoot()
	if err != nil {
		return AppInfo{}, err
	}
	return AppInfo{Name: mygo.App.Name(), Version: mygo.App.Version(), DataDir: root}, nil
}

// The page reaches Preferences through mygo, which binds the methods it can
// carry over JSON. These are the ones main needs before the page runs: they
// take the value or a Go function, so they stay out of the binding.

// Startup reads settings.json, or starts from the defaults.
func Startup(p *Preferences) error { return p.startup() }

// Apply puts the settings that live outside the page in place.
func Apply(p *Preferences) { p.apply() }

// UseWindow gives Preferences the panel its opacity and level belong to.
func UseWindow(p *Preferences, panel *mygo.Window) { p.useWindow(panel) }

// UseGlobal gives Preferences the way to register the global shortcut.
func UseGlobal(p *Preferences, fn func(string) error) { p.useGlobal(fn) }

// NotesDir is the directory the notes live in.
func NotesDir(p *Preferences) string { return p.notesDir() }

// Accel is the accelerator bound to action now.
func Accel(p *Preferences, action string) string { return p.accel(action) }
