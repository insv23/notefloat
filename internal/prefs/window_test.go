// 本模块为窗口几何持久化与多屏安全落点（window.go）提供单元测试。
// 覆盖默认落点、已知屏幕坐标保留、外接屏断开后自动拉回以及配置合并边界校验。
package prefs

import (
	"testing"

	"github.com/egoist/mygo"
)

func TestResolveBounds(t *testing.T) {
	primary := mygo.Display{
		ID:       1,
		Primary:  true,
		Bounds:   mygo.Rectangle{X: 0, Y: 0, Width: 1440, Height: 900},
		WorkArea: mygo.Rectangle{X: 0, Y: 25, Width: 1440, Height: 875},
	}
	external := mygo.Display{
		ID:       2,
		Bounds:   mygo.Rectangle{X: 1440, Y: 0, Width: 2560, Height: 1440},
		WorkArea: mygo.Rectangle{X: 1440, Y: 25, Width: 2560, Height: 1415},
	}

	t.Run("fresh normal defaults centered", func(t *testing.T) {
		got := resolveBounds(nil, false, []mygo.Display{primary}, primary)
		want := WindowBounds{
			X:      (1440 - panelDefaultWidth) / 2,
			Y:      25 + (875-panelDefaultHeight)/3,
			Width:  panelDefaultWidth,
			Height: panelDefaultHeight,
		}
		if got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	})

	t.Run("fresh compact defaults top-right", func(t *testing.T) {
		got := resolveBounds(nil, true, []mygo.Display{primary}, primary)
		want := WindowBounds{
			X:      1440 - compactDefaultWidth - compactEdgeMargin,
			Y:      25 + compactEdgeMargin,
			Width:  compactDefaultWidth,
			Height: compactDefaultHeight,
		}
		if got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	})

	t.Run("saved bounds on external display stay put", func(t *testing.T) {
		saved := &WindowBounds{X: 3500, Y: 100, Width: 320, Height: 480}
		got := resolveBounds(saved, true, []mygo.Display{primary, external}, primary)
		if got != *saved {
			t.Fatalf("got %+v, want %+v", got, *saved)
		}
	})

	t.Run("disconnected external display rehomes compact window while keeping size", func(t *testing.T) {
		saved := &WindowBounds{X: 3500, Y: 100, Width: 340, Height: 500}
		got := resolveBounds(saved, true, []mygo.Display{primary}, primary)
		want := WindowBounds{
			X:      1440 - 340 - compactEdgeMargin,
			Y:      25 + compactEdgeMargin,
			Width:  340,
			Height: 500,
		}
		if got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	})

	t.Run("saved bounds below minimum size are clamped up", func(t *testing.T) {
		saved := &WindowBounds{X: 100, Y: 80, Width: 120, Height: 100}
		got := resolveBounds(saved, true, []mygo.Display{primary}, primary)
		if got.Width != PanelMinWidth || got.Height != PanelMinHeight {
			t.Fatalf("got size %dx%d, want %dx%d", got.Width, got.Height, PanelMinWidth, PanelMinHeight)
		}
	})
}

func TestMergeSettingsWindowBounds(t *testing.T) {
	stored := Settings{
		CompactMode:   true,
		NormalBounds:  &WindowBounds{X: 200, Y: 100, Width: 880, Height: 600},
		CompactBounds: &WindowBounds{X: 1100, Y: 40, Width: 200, Height: 150},
	}
	merged := mergeSettings(DefaultSettings(), stored)
	if !merged.CompactMode {
		t.Fatal("expected CompactMode to be preserved")
	}
	if merged.NormalBounds == nil || *merged.NormalBounds != *stored.NormalBounds {
		t.Fatalf("NormalBounds = %+v, want %+v", merged.NormalBounds, stored.NormalBounds)
	}
	if merged.CompactBounds == nil || merged.CompactBounds.Width != PanelMinWidth || merged.CompactBounds.Height != PanelMinHeight {
		t.Fatalf("CompactBounds = %+v, want clamped min size", merged.CompactBounds)
	}
}
