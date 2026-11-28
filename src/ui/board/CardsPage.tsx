import { listBoard, resetBoardLayout } from "../../shared/cards";
import type { BoardItem } from "../../shared/types";
import { useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import { BoardGrid } from "./BoardGrid";
import "./board.css";

/** 卡片 page: every board card that is not pinned to the 导航 page. */
export function CardsPage() {
	const { go } = useShell();
	const board = useStoreQuery(["board"], listBoard, [] as BoardItem[]);
	const count = board.filter((i) => !i.pinned).length;
	return (
		<div className="home">
			<section className="section" id="today">
				<div className="sec-head">
					<span className="pin-title sec-name">
						<Icon name="blocks" size="s" />
						卡片
						{count > 0 && <span className="sec-count">{count}</span>}
					</span>
					<div className="right">
						<button type="button" className="btn ghost sm" onClick={() => void resetBoardLayout()} title="恢复默认的卡片顺序、尺寸和固定位置">
							<Icon name="refresh" size="s" />
							重置布局
						</button>
						<button type="button" className="btn ghost sm" onClick={() => go("customize")}>
							<Icon name="layout" size="s" />
							定制
						</button>
					</div>
				</div>
				<BoardGrid variant="full" />
				{count === 0 && (
					<button type="button" className="cards-empty" onClick={() => go("customize")}>
						<Icon name="plus" size="s" />
						{board.length ? "卡片都固定到了导航页 · 从卡片库添加更多" : "还没有卡片 · 从卡片库添加"}
					</button>
				)}
			</section>
		</div>
	);
}
