import { useEffect, useState } from "react";
import { reviewFocusSession } from "../../shared/features/focus";
import { finishFocus } from "../../shared/records";
import type { FocusState } from "../../shared/types";
import { Status } from "../cards/CardFrame";
import { useAsyncAction } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import "./panels.css";

export function formatFocusClock(ms: number): string {
	const totalSec = Math.max(0, Math.ceil(ms / 1000));
	const h = Math.floor(totalSec / 3600);
	const m = Math.floor((totalSec % 3600) / 60);
	const s = totalSec % 60;
	const mm = String(m).padStart(2, "0");
	const ss = String(s).padStart(2, "0");
	return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Full-screen countdown shown while a focus session is active. Stays mounted while active (toggling `.open`)
 * so both entering and leaving play a smooth fade/scale transition against the hidden page underneath.
 */
export function FocusScreen({ focus, open, onBack }: { focus?: FocusState; open: boolean; onBack: () => void }) {
	const { toast } = useShell();
	const [now, setNow] = useState(Date.now);
	const action = useAsyncAction();
	// Keep the last active snapshot so the exit transition doesn't empty its text mid-fade,
	// and always keep the outer section mounted so the very first entrance plays its CSS transition.
	const [lastActive, setLastActive] = useState<FocusState | undefined>(focus?.active ? focus : undefined);
	const shown = focus?.active ? focus : lastActive;

	useEffect(() => {
		if (focus?.active) setLastActive(focus);
	}, [focus]);

	useEffect(() => {
		if (!open || !focus?.active) return;
		setNow(Date.now());
		const t = setInterval(() => setNow(Date.now()), 500);
		return () => clearInterval(t);
	}, [open, focus?.active]);

	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			onBack();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [open, onBack]);

	const total = shown ? Math.max(1, shown.endsAt - shown.startedAt) : 1;
	const left = shown ? Math.max(0, shown.endsAt - now) : 0;
	const progress = Math.min(100, Math.max(0, ((total - left) / total) * 100));
	const endTime = shown ? new Date(shown.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

	const end = () =>
		action.run(async (signal) => {
			const session = await finishFocus();
			toast("专注已结束，正在生成复盘…");
			if (session) await reviewFocusSession(session.id, signal);
		});

	return (
		<section className={`focus-screen${open && shown ? " open" : ""}`} role="dialog" aria-modal={open && !!shown} aria-hidden={!open || !shown} aria-label="专注倒计时">
			{shown && (
				<>
					<div className="fs-top">
						<button type="button" className="pill fs-back" onClick={onBack} title="暂时切回页面（不结束专注）">
							<Icon name="left" size="s" />
							切回页面
						</button>
					</div>

					<div className="fs-center">
						<div className="fs-badge">
							<span className="fs-dot" />
							<span>专注中</span>
							<span className="fs-sep">·</span>
							<span>预计 {endTime} 结束</span>
						</div>

						<h1 className="fs-goal">{shown.goal}</h1>

						<div className="fs-clock" aria-live="off">
							{formatFocusClock(left)}
						</div>

						<div className="fs-progress" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
							<span style={{ width: `${progress}%` }} />
						</div>

						<div className="fs-meta">
							分心提醒 {shown.interruptions} 次 · 访问 {Object.keys(shown.visits).length} 个网站
						</div>

						<div className="fs-actions">
							<button type="button" className="btn fs-btn" onClick={onBack}>
								<Icon name="layout" size="s" />
								切回页面
							</button>
							<button type="button" className="btn primary fs-btn fs-end" disabled={action.busy} onClick={end}>
								<Icon name="stop" size="s" />
								{action.busy ? "正在结束…" : "结束并复盘"}
							</button>
						</div>

						<Status action={action} label="正在结束并生成复盘…" />
					</div>
				</>
			)}
		</section>
	);
}
