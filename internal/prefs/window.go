// 本模块负责 Notefloat 悬浮面板的窗口几何状态与双形态切换（正常态 ↔ 紧凑态）。
// 主要职责：维护正常态与紧凑态各自独立的窗口位置和尺寸，监听窗口移动与缩放并防抖落盘到
// settings.json（保证强退与重启后不丢失），在切屏或拔掉外接显示器时将窗口安全拉回可见区域。
// 职责范围仅限窗口几何持久化与模式切换，不涉及前端布局或全局快捷键。
package prefs

import (
	"log"
	"time"

	"github.com/egoist/mygo"
)

// PanelMinWidth and PanelMinHeight are the smallest size the panel can be
// resized to, small enough to sit beside another window as a floating note.
const (
	PanelMinWidth  = 280
	PanelMinHeight = 220

	panelDefaultWidth    = 900
	panelDefaultHeight   = 620
	compactDefaultWidth  = 320
	compactDefaultHeight = 440
	compactEdgeMargin    = 20

	boundsSaveDelay      = 300 * time.Millisecond
	boundsSuppressWindow = 350 * time.Millisecond
)

// WindowBounds is a saved window frame in screen coordinates (DIPs).
type WindowBounds struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

func (b WindowBounds) rect() mygo.Rectangle {
	return mygo.Rectangle{X: b.X, Y: b.Y, Width: b.Width, Height: b.Height}
}

func boundsFromRect(r mygo.Rectangle) WindowBounds {
	return WindowBounds{X: r.X, Y: r.Y, Width: r.Width, Height: r.Height}
}

func cloneBounds(b *WindowBounds) *WindowBounds {
	if b == nil || b.Width <= 0 || b.Height <= 0 {
		return nil
	}
	cp := *b
	cp.Width = max(cp.Width, PanelMinWidth)
	cp.Height = max(cp.Height, PanelMinHeight)
	return &cp
}

func boundsEqual(a *WindowBounds, b WindowBounds) bool {
	return a != nil && *a == b
}

// InitialPanelSize returns the width and height the panel should start with
// for whichever mode was active last, so it opens without resizing on screen.
func InitialPanelSize(p *Preferences) (width, height int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.settings.CompactMode {
		if b := p.settings.CompactBounds; b != nil && b.Width > 0 && b.Height > 0 {
			return max(b.Width, PanelMinWidth), max(b.Height, PanelMinHeight)
		}
		return compactDefaultWidth, compactDefaultHeight
	}
	if b := p.settings.NormalBounds; b != nil && b.Width > 0 && b.Height > 0 {
		return max(b.Width, PanelMinWidth), max(b.Height, PanelMinHeight)
	}
	return panelDefaultWidth, panelDefaultHeight
}

// PlaceInitial restores the saved position and size for the active mode before
// the panel appears for the first time in a run, or falls back to a sensible
// spot on the cursor's display when no position has been saved yet or its
// display is gone.
func PlaceInitial(p *Preferences) {
	p.mu.Lock()
	panel := p.panel
	p.mu.Unlock()
	if panel == nil {
		return
	}

	displays := mygo.Screen.Displays()
	cursor := mygo.Screen.CursorScreenPoint()
	ref := displayNearestPoint(cursor, displays)

	p.mu.Lock()
	compact := p.settings.CompactMode
	saved := p.activeBoundsLocked()
	target := resolveBounds(saved, compact, displays, ref)
	changed := !boundsEqual(saved, target)
	p.setActiveBoundsLocked(target)
	p.boundsReady = true
	p.suppressUntil = time.Now().Add(boundsSuppressWindow)
	if changed {
		if err := p.save(); err != nil {
			log.Printf("saving initial window bounds: %v", err)
		}
	}
	p.mu.Unlock()

	panel.SetBounds(target.rect())
}

// FlushWindowBounds writes any pending move/resize of the panel to settings.json
// immediately, used right before hiding or quitting the app.
func FlushWindowBounds(p *Preferences) {
	p.mu.Lock()
	panel := p.panel
	p.mu.Unlock()

	var cur mygo.Rectangle
	var hasCur bool
	if panel != nil && panel.IsVisible() {
		cur = panel.Bounds()
		hasCur = cur.Width >= PanelMinWidth && cur.Height >= PanelMinHeight
	}

	p.mu.Lock()
	defer p.mu.Unlock()
	if p.boundsTimer != nil {
		p.boundsTimer.Stop()
		p.boundsTimer = nil
	}
	if hasCur && p.boundsReady && !time.Now().Before(p.suppressUntil) {
		wb := boundsFromRect(cur)
		if !boundsEqual(p.activeBoundsLocked(), wb) {
			p.setActiveBoundsLocked(wb)
			p.boundsDirty = true
		}
	}
	if p.boundsDirty {
		p.boundsDirty = false
		if err := p.save(); err != nil {
			log.Printf("saving window bounds: %v", err)
		}
	}
}

// ToggleCompactMode switches the panel between its regular frame and its
// compact floating-note frame, remembering both positions and sizes in
// settings.json immediately.
func (p *Preferences) ToggleCompactMode() (bool, error) {
	p.mu.Lock()
	panel := p.panel
	p.mu.Unlock()

	var cur mygo.Rectangle
	var visible bool
	if panel != nil {
		visible = panel.IsVisible()
		cur = panel.Bounds()
	}
	displays := mygo.Screen.Displays()
	cursor := mygo.Screen.CursorScreenPoint()

	var ref mygo.Display
	if visible && cur.Width >= PanelMinWidth && cur.Height >= PanelMinHeight {
		ref = displayForRect(cur, displays, cursor)
	} else {
		ref = displayNearestPoint(cursor, displays)
	}

	p.mu.Lock()
	if err := p.load(); err != nil {
		p.mu.Unlock()
		return false, err
	}
	if p.boundsTimer != nil {
		p.boundsTimer.Stop()
		p.boundsTimer = nil
	}
	p.boundsDirty = false

	// Record the outgoing mode's latest frame before switching so a drag right
	// before clicking the toggle is never lost.
	if visible && cur.Width >= PanelMinWidth && cur.Height >= PanelMinHeight {
		p.setActiveBoundsLocked(boundsFromRect(cur))
	}

	next := !p.settings.CompactMode
	p.settings.CompactMode = next

	target := resolveBounds(p.activeBoundsLocked(), next, displays, ref)
	p.setActiveBoundsLocked(target)
	p.boundsReady = true
	p.suppressUntil = time.Now().Add(boundsSuppressWindow)

	err := p.save()
	p.mu.Unlock()

	if panel != nil {
		panel.SetBounds(target.rect())
	}
	if err != nil {
		return next, err
	}
	return next, nil
}

// attachWindow subscribes to move and resize notifications so user drags are
// persisted shortly after the pointer settles.
func (p *Preferences) attachWindow(panel *mygo.Window) {
	if panel == nil {
		return
	}
	panel.OnMove(p.onWindowBoundsChanged)
	panel.OnResize(p.onWindowBoundsChanged)
}

func (p *Preferences) onWindowBoundsChanged() {
	p.mu.Lock()
	panel := p.panel
	p.mu.Unlock()
	if panel == nil || !panel.IsVisible() {
		return
	}
	cur := panel.Bounds()
	if cur.Width < PanelMinWidth || cur.Height < PanelMinHeight {
		return
	}
	wb := boundsFromRect(cur)

	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.boundsReady || time.Now().Before(p.suppressUntil) {
		return
	}
	if boundsEqual(p.activeBoundsLocked(), wb) {
		return
	}
	p.setActiveBoundsLocked(wb)
	p.boundsDirty = true
	if p.boundsTimer != nil {
		p.boundsTimer.Stop()
	}
	p.boundsTimer = time.AfterFunc(boundsSaveDelay, p.saveDebouncedBounds)
}

func (p *Preferences) saveDebouncedBounds() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.boundsTimer = nil
	if !p.boundsDirty {
		return
	}
	p.boundsDirty = false
	if err := p.save(); err != nil {
		log.Printf("saving window bounds: %v", err)
	}
}

func (p *Preferences) activeBoundsLocked() *WindowBounds {
	if p.settings.CompactMode {
		return p.settings.CompactBounds
	}
	return p.settings.NormalBounds
}

func (p *Preferences) setActiveBoundsLocked(b WindowBounds) {
	cp := b
	if p.settings.CompactMode {
		p.settings.CompactBounds = &cp
	} else {
		p.settings.NormalBounds = &cp
	}
}

// resolveBounds returns a safe on-screen frame for the requested mode. A saved
// frame that is still reachable on a connected display keeps its position; one
// whose display disappeared keeps its size (clamped) and moves onto ref.
func resolveBounds(saved *WindowBounds, compact bool, displays []mygo.Display, ref mygo.Display) WindowBounds {
	if saved == nil || saved.Width <= 0 || saved.Height <= 0 {
		return defaultBoundsForDisplay(compact, ref)
	}
	w := max(saved.Width, PanelMinWidth)
	h := max(saved.Height, PanelMinHeight)

	if len(displays) == 0 {
		return WindowBounds{X: saved.X, Y: saved.Y, Width: w, Height: h}
	}

	if d, ok := displayHoldingTitlebar(WindowBounds{X: saved.X, Y: saved.Y, Width: w, Height: h}, displays); ok {
		wa := d.WorkArea
		if wa.Width > 0 {
			w = min(w, max(wa.Width, PanelMinWidth))
		}
		if wa.Height > 0 {
			h = min(h, max(wa.Height, PanelMinHeight))
		}
		y := saved.Y
		if y < wa.Y {
			y = wa.Y
		}
		maxY := wa.Y + wa.Height - min(h, 48)
		if wa.Height > 0 && y > maxY {
			y = max(wa.Y, maxY)
		}
		return WindowBounds{X: saved.X, Y: y, Width: w, Height: h}
	}

	// Saved display is gone: preserve the user's chosen dimensions (clamped to
	// fit) and place the window cleanly on the reference display.
	return placeOnDisplay(w, h, compact, ref)
}

func defaultBoundsForDisplay(compact bool, d mygo.Display) WindowBounds {
	w, h := panelDefaultWidth, panelDefaultHeight
	if compact {
		w, h = compactDefaultWidth, compactDefaultHeight
	}
	return placeOnDisplay(w, h, compact, d)
}

func placeOnDisplay(w, h int, compact bool, d mygo.Display) WindowBounds {
	wa := d.WorkArea
	if wa.Width <= 0 || wa.Height <= 0 {
		wa = d.Bounds
	}
	if wa.Width <= 0 || wa.Height <= 0 {
		return WindowBounds{X: 0, Y: 0, Width: w, Height: h}
	}
	w = min(max(w, PanelMinWidth), max(wa.Width, PanelMinWidth))
	h = min(max(h, PanelMinHeight), max(wa.Height, PanelMinHeight))
	if compact {
		x := max(wa.X, wa.X+wa.Width-w-compactEdgeMargin)
		y := wa.Y + compactEdgeMargin
		if y+h > wa.Y+wa.Height {
			y = max(wa.Y, wa.Y+wa.Height-h)
		}
		return WindowBounds{X: x, Y: y, Width: w, Height: h}
	}
	return WindowBounds{
		X:      wa.X + max(0, (wa.Width-w)/2),
		Y:      wa.Y + max(0, (wa.Height-h)/3),
		Width:  w,
		Height: h,
	}
}

// displayHoldingTitlebar reports the connected display whose work area holds
// enough of the window's top bar for the user to see and drag it.
func displayHoldingTitlebar(b WindowBounds, displays []mygo.Display) (mygo.Display, bool) {
	const (
		titlebarHeight = 40
		minVisibleW    = 60
		minVisibleH    = 16
	)
	barBottom := b.Y + min(b.Height, titlebarHeight)
	bestArea := 0
	var best mygo.Display
	for _, d := range displays {
		wa := d.WorkArea
		if wa.Width <= 0 || wa.Height <= 0 {
			wa = d.Bounds
		}
		ix := min(b.X+b.Width, wa.X+wa.Width) - max(b.X, wa.X)
		iy := min(barBottom, wa.Y+wa.Height) - max(b.Y, wa.Y)
		if ix < minVisibleW || iy < minVisibleH {
			continue
		}
		if area := ix * iy; area > bestArea {
			bestArea = area
			best = d
		}
	}
	return best, bestArea > 0
}

func displayForRect(r mygo.Rectangle, displays []mygo.Display, fallback mygo.Point) mygo.Display {
	bestArea := 0
	var best mygo.Display
	for _, d := range displays {
		wa := d.WorkArea
		if wa.Width <= 0 || wa.Height <= 0 {
			wa = d.Bounds
		}
		ix := min(r.X+r.Width, wa.X+wa.Width) - max(r.X, wa.X)
		iy := min(r.Y+r.Height, wa.Y+wa.Height) - max(r.Y, wa.Y)
		if ix > 0 && iy > 0 {
			if area := ix * iy; area > bestArea {
				bestArea = area
				best = d
			}
		}
	}
	if bestArea > 0 {
		return best
	}
	return displayNearestPoint(fallback, displays)
}

func displayNearestPoint(pt mygo.Point, displays []mygo.Display) mygo.Display {
	if len(displays) == 0 {
		return mygo.Display{}
	}
	for _, d := range displays {
		b := d.Bounds
		if pt.X >= b.X && pt.X < b.X+b.Width && pt.Y >= b.Y && pt.Y < b.Y+b.Height {
			return d
		}
	}
	// Primary display is always first in mygo.Screen.Displays().
	return displays[0]
}
