import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { saveAppearance } from "../../shared/appearance";
import { useShell } from "../shell/context";
import { Greeting } from "./Greeting";
import { NavSites } from "./NavSites";
import { PinnedCards } from "./PinnedCards";
import "./nav.css";

/**
 * Auto fit keeps page 0 above the composer by giving up, in order: nav rows, greeting size, then pinned cards
 * (→ chip strip). Each stage renders, measures the page and steps further; all in layout effects, before paint.
 */
interface Fit {
	run: number;
	stage: "rows" | "tight" | "collapsed" | "loose" | "settled";
	rows: number;
	tight: boolean;
	collapsed: boolean;
}

const startFit = (run: number): Fit => ({ run, stage: "rows", rows: Infinity, tight: false, collapsed: false });

/** Page 0 (导航): greeting, site navigation, pinned cards. */
export function NavPage() {
	const { appearance, view, setPage } = useShell();
	const homeRef = useRef<HTMLDivElement>(null);
	const [expanded, setExpanded] = useState(false);
	const [fit, setFit] = useState<Fit>(() => startFit(0));
	const minimal = appearance.minimal && appearance.showGreeting && view === "home";
	const minimalRef = useRef(minimal);
	minimalRef.current = minimal;
	const needsRefitRef = useRef(minimal);
	const auto = appearance.navRows === "auto" && !expanded;

	const refit = useCallback(() => {
		if (minimalRef.current) {
			needsRefitRef.current = true;
			return;
		}
		needsRefitRef.current = false;
		setFit((f) => startFit(f.run + 1));
	}, []);

	// Only re-run auto-fit on leaving minimal mode if the tab started in minimal mode or resized while minimal.
	useEffect(() => {
		if (minimal || !needsRefitRef.current) return;
		const timer = setTimeout(refit, 500);
		return () => clearTimeout(timer);
	}, [minimal, refit]);

	const toggleMinimal = useCallback(() => {
		const next = !appearance.minimal;
		if (next) setPage(0);
		void saveAppearance({ minimal: next });
	}, [appearance.minimal, setPage]);

	useLayoutEffect(refit, [
		auto,
		appearance.navCols,
		appearance.iconSize,
		appearance.showLabels,
		appearance.showGreeting,
		appearance.showNav,
		appearance.showPinned,
		appearance.fontSize,
		appearance.width,
		appearance.widgetCols,
		view === "customize" || view === "appearance",
	]);

	// Window resizes, plus height-only changes of the page (the composer dock pads it via --dock-h).
	// Width-only changes are ignored: a scrollbar appearing mid-fit must not restart the fit.
	useEffect(() => {
		const page = homeRef.current?.parentElement;
		if (!page) return;
		let height = page.clientHeight;
		const observer = new ResizeObserver(() => {
			if (Math.abs(page.clientHeight - height) < 1) return;
			height = page.clientHeight;
			refit();
		});
		observer.observe(page);
		window.addEventListener("resize", refit);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", refit);
		};
	}, [refit]);

	useLayoutEffect(() => {
		const home = homeRef.current;
		const page = home?.parentElement;
		if (!auto || minimal || !home || !page || fit.stage === "settled") return;
		const fits = page.scrollHeight <= page.clientHeight + 1;
		// A refit queued in the same commit (e.g. by a child) wins over this step.
		const step = (next: Partial<Fit>) => setFit((f) => (f.run === fit.run ? { ...f, ...next } : f));
		switch (fit.stage) {
			case "rows": {
				if (fits) return;
				let current = fit.rows;
				if (!Number.isFinite(current)) {
					const grid = home.querySelector(".nav-grid");
					const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length || appearance.navCols : appearance.navCols;
					current = grid ? Math.ceil(grid.querySelectorAll(".site").length / cols) : 0;
				}
				step(current > 1 ? { rows: current - 1 } : { rows: 1, stage: "tight", tight: true });
				return;
			}
			case "tight": {
				if (fits) return;
				const grid = home.querySelector<HTMLElement>(".wgrid.pinned");
				const rowH = grid ? Number.parseFloat(getComputedStyle(grid).gridAutoRows) || 220 : 0;
				const extra = grid ? Math.max(0, grid.offsetHeight - rowH) : 0;
				// Multi-row or taller pinned cards should scroll on the nav page instead of collapsing to chips.
				if (extra > 1 && page.scrollHeight - extra <= page.clientHeight + 1) {
					step({ stage: "settled" });
					return;
				}
				step({ stage: "collapsed", collapsed: true });
				return;
			}
			case "collapsed":
				// Collapsed pinned cards may leave room for the full greeting again.
				if (fits) step({ stage: "loose", tight: false });
				return;
			case "loose":
				if (!fits) step({ stage: "settled", tight: true });
				return;
		}
	}, [fit, auto, minimal, appearance.navCols]);

	const rows = expanded ? Infinity : appearance.navRows === "auto" ? fit.rows : appearance.navRows;
	const tight = !minimal && auto && fit.tight;

	return (
		<div className={`home${tight ? " tight" : ""}`} ref={homeRef}>
			{appearance.showGreeting && <Greeting onLayout={refit} minimal={minimal} onToggleMinimal={toggleMinimal} />}
			<div className="nav-extra" aria-hidden={minimal}>
				<div className="nav-extra-in">
					{appearance.showNav && <NavSites rows={rows} expanded={expanded} onToggleExpand={() => setExpanded((x) => !x)} onLayout={refit} />}
					{appearance.showPinned && <PinnedCards collapsed={auto && fit.collapsed} onLayout={refit} />}
				</div>
			</div>
			{/* Pull past the bottom to reach 卡片: painted by Pages through --pull on the page (no state here). */}
			{!minimal && (
				<div className="nav-pull" aria-hidden="true">
					<span className="nav-pull-bar" />
					<span>继续下滑，查看全部卡片</span>
				</div>
			)}
		</div>
	);
}
