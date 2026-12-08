'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Flag,
  Landmark,
  Map as MapIcon,
  RefreshCw,
} from 'lucide-react';
import { PalaceBlueprint } from './PalaceBlueprint';
import {
  activePalaceRoomIds,
  defaultPalaceBlock,
  palaceRoomWeakSpotInput,
  palaceSceneLabel,
  suggestPalaceGrade,
  validPalaceBlocks,
} from '@/lib/kb/palace';
import type {
  FsrsRatingKey,
  KbDocDetail,
  Palace,
  PalaceRoom,
  PalaceView,
  WeakSpotMarkInput,
  WeakSpotRecord,
} from '@/lib/kb/types';

const VIEW_TABS: ReadonlyArray<{ key: PalaceView; label: string; icon: typeof BookOpen }> = [
  { key: 'explore', label: '蓝图', icon: BookOpen },
  { key: 'journey', label: '动线', icon: MapIcon },
  { key: 'quiz', label: '盲讲', icon: EyeOff },
];

const GRADE_BUTTONS: ReadonlyArray<{
  key: FsrsRatingKey;
  label: string;
  hint: string;
  className: string;
}> = [
  { key: 'again', label: 'Again', hint: '重来', className: 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' },
  { key: 'hard', label: 'Hard', hint: '过两天', className: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100' },
  { key: 'good', label: 'Good', hint: '正常排期', className: 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100' },
  { key: 'easy', label: 'Easy', hint: '拉长间隔', className: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' },
];

function PointText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={index}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </>
  );
}

function RoomContent({ room }: { room: PalaceRoom }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-[var(--ink-primary)]">
          {room.locusName}
        </span>
        <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]">
          {palaceSceneLabel(room.scene)}
        </span>
        {room.highlight && (
          <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
            重点房间
          </span>
        )}
      </div>
      <div className="text-xs font-medium text-indigo-800">{room.techTitle}</div>
      <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">{room.story}</p>
      {room.points.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-[var(--ink-primary)]">
          {room.points.map((point, index) => (
            <li key={`${room.id}-point-${index}`}>
              <PointText text={point} />
            </li>
          ))}
        </ul>
      )}
      {room.quizPrompt && (
        <p className="rounded-lg border border-dashed border-indigo-200 bg-indigo-50/50 px-2.5 py-1.5 text-[11px] text-indigo-900">
          口述提示：{room.quizPrompt}
        </p>
      )}
    </div>
  );
}

function GradeBar({
  clean,
  fuzzy,
  busy,
  notice,
  onGrade,
}: {
  clean: number;
  fuzzy: number;
  busy: boolean;
  notice: string;
  onGrade: (rating: FsrsRatingKey) => void;
}) {
  const suggested = suggestPalaceGrade(clean, fuzzy);
  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-indigo-900">
          本轮：<strong>秒记 {clean}</strong> · <strong>模糊 {fuzzy}</strong>
          <span className="ml-2 text-[11px] text-indigo-700">
            建议 {suggested.toUpperCase()}（只在你点击后写入排期）
          </span>
        </div>
        {notice && (
          <span className="text-[11px] font-medium text-emerald-700">{notice}</span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {GRADE_BUTTONS.map((button) => {
          const isSuggested = button.key === suggested;
          return (
            <button
              key={button.key}
              type="button"
              disabled={busy}
              onClick={() => onGrade(button.key)}
              className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${button.className} ${
                isSuggested ? 'ring-2 ring-indigo-300 ring-offset-1' : ''
              }`}
              title={`${button.label} · ${button.hint}`}
            >
              <span>{button.label}</span>
              <span className="text-[10px] opacity-70">{button.hint}</span>
              {isSuggested && (
                <span className="rounded bg-indigo-100 px-1 py-px text-[9px] font-semibold text-indigo-800">
                  建议
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 记忆宫殿模式：explore / journey / quiz 三视图。
 * 模糊/秒记与 FSRS 只通过既有 API 回调写入；打开宫殿本身不写任何状态。
 */
export function PalaceMode({
  doc,
  palaceView,
  onPalaceViewChange,
  weakSpots,
  onMarkWeakSpot,
  onResolveWeakSpot,
  onRate,
  ratingBusy = false,
  initialPalaceId,
}: {
  doc: KbDocDetail;
  palaceView: PalaceView;
  onPalaceViewChange: (view: PalaceView) => void;
  weakSpots?: Record<string, WeakSpotRecord>;
  onMarkWeakSpot?: (input: WeakSpotMarkInput) => void;
  onResolveWeakSpot?: (key: string) => void;
  onRate?: (rating: FsrsRatingKey) => void;
  ratingBusy?: boolean;
  initialPalaceId?: string | null;
}) {
  const blocks = useMemo(() => validPalaceBlocks(doc.palaceBlocks), [doc]);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialPalaceId ?? defaultPalaceBlock(doc.palaceBlocks)?.palace?.id ?? null
  );
  const block =
    blocks.find((candidate) => candidate.palace?.id === selectedId) ??
    blocks[0] ??
    null;
  const palace: Palace | null = block?.palace ?? null;

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [journeyIndex, setJourneyIndex] = useState(0);
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [marks, setMarks] = useState<Record<string, 'fuzzy' | 'clean'>>({});
  const [onlyWeakSnapshot, setOnlyWeakSnapshot] = useState<string[] | null>(null);
  const [roundEnded, setRoundEnded] = useState(false);
  const [gradeNotice, setGradeNotice] = useState('');
  const [markNotice, setMarkNotice] = useState('');

  const palaceId = palace?.id ?? null;

  useEffect(() => {
    setSelectedRoomId(null);
    setJourneyIndex(0);
    setRevealed(new Set());
    setMarks({});
    setOnlyWeakSnapshot(null);
    setRoundEnded(false);
    setGradeNotice('');
    setMarkNotice('');
  }, [palaceId]);

  const weakRoomIds = useMemo(
    () => (palace ? new Set(activePalaceRoomIds(palace, weakSpots)) : new Set<string>()),
    [palace, weakSpots]
  );

  const allRoomIds = useMemo(
    () => (palace ? palace.rooms.map((room) => room.id) : []),
    [palace]
  );

  const quizRoomIds = onlyWeakSnapshot ?? allRoomIds;

  // 切到 journey / quiz 时落到可操作的第一个房间；切宫殿由上面的 effect 重置。
  useEffect(() => {
    if (!palace) return;
    if (palaceView === 'journey') {
      setSelectedRoomId(palace.rooms[Math.min(journeyIndex, palace.rooms.length - 1)]?.id ?? null);
    } else if (palaceView === 'quiz') {
      const ids = onlyWeakSnapshot ?? palace.rooms.map((room) => room.id);
      setSelectedRoomId((prev) => (prev && ids.includes(prev) ? prev : ids[0] ?? null));
    }
    // 只在视图/宫殿切换时校正；本轮内的标记与刷新不应把选择重置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [palaceView, palaceId]);

  if (!palace) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--ink-secondary)]">
        当前文档暂未包含合法的记忆宫殿。
      </div>
    );
  }

  const roomById = new Map(palace.rooms.map((room) => [room.id, room]));
  const selectedRoom = selectedRoomId ? roomById.get(selectedRoomId) ?? null : null;
  const journeyRoom =
    palace.rooms[Math.min(journeyIndex, palace.rooms.length - 1)] ?? null;
  const activeRoom = palaceView === 'journey' ? journeyRoom : selectedRoom;

  const allRevealed =
    quizRoomIds.length > 0 && quizRoomIds.every((roomId) => revealed.has(roomId));
  const showGrade = palaceView === 'quiz' && (roundEnded || allRevealed);
  const cleanCount = Object.values(marks).filter((mark) => mark === 'clean').length;
  const fuzzyCount = Object.values(marks).filter((mark) => mark === 'fuzzy').length;

  const handleSelectRoom = (roomId: string) => {
    setSelectedRoomId(roomId);
    if (palaceView === 'journey') {
      const index = palace.rooms.findIndex((room) => room.id === roomId);
      if (index >= 0) setJourneyIndex(index);
    }
  };

  const handleToggleOnlyWeak = () => {
    if (onlyWeakSnapshot) {
      setOnlyWeakSnapshot(null);
      setSelectedRoomId(allRoomIds[0] ?? null);
      return;
    }
    const ids = activePalaceRoomIds(palace, weakSpots);
    setOnlyWeakSnapshot(ids);
    setSelectedRoomId(ids[0] ?? null);
    setRoundEnded(false);
    setRevealed(new Set());
  };

  const handleReveal = () => {
    if (!selectedRoomId) return;
    setRevealed((prev) => {
      const next = new Set(prev);
      next.add(selectedRoomId);
      return next;
    });
  };

  const handleMarkFuzzy = () => {
    if (!activeRoom) return;
    onMarkWeakSpot?.(palaceRoomWeakSpotInput(palace, activeRoom, true));
    setMarks((prev) => ({ ...prev, [activeRoom.id]: 'fuzzy' }));
    setMarkNotice(`已把「${activeRoom.locusName}」记为模糊，刷新后仍在。`);
  };

  const handleMarkClean = () => {
    if (!activeRoom) return;
    const key = palaceRoomWeakSpotInput(palace, activeRoom).key;
    if (weakRoomIds.has(activeRoom.id)) {
      onResolveWeakSpot?.(key);
    }
    setMarks((prev) => ({ ...prev, [activeRoom.id]: 'clean' }));
    setMarkNotice(
      weakRoomIds.has(activeRoom.id)
        ? `「${activeRoom.locusName}」已秒记，活跃卡壳已消红。`
        : `「${activeRoom.locusName}」已秒记。`
    );
  };

  const handleGrade = (rating: FsrsRatingKey) => {
    onRate?.(rating);
    setGradeNotice('已记录评分，FSRS 排期已更新。');
  };

  const onlyWeakEmpty =
    palaceView === 'quiz' && onlyWeakSnapshot !== null && onlyWeakSnapshot.length === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Landmark className="h-4 w-4 text-indigo-700" />
          <span className="text-sm font-semibold text-indigo-900">{palace.title}</span>
          <span className="rounded border border-indigo-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
            {palace.rooms.length} 个房间
          </span>
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
              weakRoomIds.size > 0
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)]'
            }`}
          >
            模糊 {weakRoomIds.size}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {blocks.length > 1 && (
            <div
              role="group"
              aria-label="切换宫殿"
              className="inline-flex flex-wrap rounded-lg border border-indigo-200 bg-white p-0.5 text-[11px]"
            >
              {blocks.map((candidate) => {
                const id = candidate.palace?.id ?? candidate.id;
                const active = id === palace.id;
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedId(id)}
                    className={`rounded-md px-2 py-1 font-medium ${
                      active
                        ? 'bg-indigo-700 text-white'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {candidate.palace?.title ?? id}
                  </button>
                );
              })}
            </div>
          )}

          <div
            role="group"
            aria-label="宫殿视图"
            className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5 text-[11px]"
          >
            {VIEW_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = palaceView === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onPalaceViewChange(tab.key)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium ${
                    active
                      ? 'bg-indigo-700 text-white'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {palaceView === 'quiz' && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
          <button
            type="button"
            aria-pressed={onlyWeakSnapshot !== null}
            onClick={handleToggleOnlyWeak}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-medium ${
              onlyWeakSnapshot !== null
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            只刷模糊（{weakRoomIds.size}）
          </button>
          <span className="text-[11px] text-[var(--ink-secondary)]">
            第 {quizRoomIds.filter((id) => revealed.has(id)).length} / {quizRoomIds.length} 个房间已揭开
          </span>
          <button
            type="button"
            onClick={() => setRoundEnded(true)}
            className="ml-auto rounded-md border border-indigo-300 bg-white px-2.5 py-1 font-medium text-indigo-800 hover:bg-indigo-50"
          >
            结束本轮盲讲
          </button>
        </div>
      )}

      {onlyWeakEmpty ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-6 text-sm text-emerald-900">
          <div className="font-semibold">当前宫殿没有仍活跃的模糊房间</div>
          <p className="mt-1 text-xs">
            这不是一整轮空考。可以切回全部房间继续盲讲，或先在盲讲里把讲不清的房间标为「模糊」。
          </p>
          <button
            type="button"
            onClick={handleToggleOnlyWeak}
            className="mt-3 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
          >
            切回全部房间
          </button>
        </div>
      ) : (
        <>
          <PalaceBlueprint
            palace={palace}
            selectedRoomId={
              palaceView === 'journey' ? journeyRoom?.id ?? null : selectedRoomId
            }
            revealedRoomIds={revealed}
            occluded={palaceView === 'quiz'}
            weakRoomIds={weakRoomIds}
            onSelectRoom={handleSelectRoom}
          />

          {palaceView === 'explore' && (
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
              {selectedRoom ? (
                <RoomContent room={selectedRoom} />
              ) : (
                <p className="text-xs text-[var(--ink-secondary)]">
                  点击蓝图上的任意房间，查看它的地点线索、故事、要点与口述提示。
                </p>
              )}
            </div>
          )}

          {palaceView === 'journey' && journeyRoom && (
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-secondary)]">
                <span>
                  动线 {journeyIndex + 1} / {palace.rooms.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={journeyIndex === 0}
                    onClick={() => {
                      const next = Math.max(0, journeyIndex - 1);
                      setJourneyIndex(next);
                      setSelectedRoomId(palace.rooms[next]?.id ?? null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 font-medium text-[var(--ink-primary)] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    上一站
                  </button>
                  <button
                    type="button"
                    disabled={journeyIndex >= palace.rooms.length - 1}
                    onClick={() => {
                      const next = Math.min(palace.rooms.length - 1, journeyIndex + 1);
                      setJourneyIndex(next);
                      setSelectedRoomId(palace.rooms[next]?.id ?? null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 font-medium text-[var(--ink-primary)] disabled:opacity-40"
                  >
                    下一站
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPalaceViewChange('quiz')}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2 py-1 font-medium text-indigo-800 hover:bg-indigo-100"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    进入遮挡盲讲
                  </button>
                </div>
              </div>
              <RoomContent room={journeyRoom} />
            </div>
          )}

          {palaceView === 'quiz' && (
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
              {!selectedRoom ? (
                <p className="text-xs text-[var(--ink-secondary)]">
                  点击蓝图上的房间开始遮挡盲讲。
                </p>
              ) : revealed.has(selectedRoom.id) ? (
                <div className="space-y-3">
                  <RoomContent room={selectedRoom} />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleMarkFuzzy}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                        marks[selectedRoom.id] === 'fuzzy'
                          ? 'border-amber-300 bg-amber-50 text-amber-800'
                          : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                      }`}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      模糊
                    </button>
                    <button
                      type="button"
                      onClick={handleMarkClean}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                        marks[selectedRoom.id] === 'clean'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      秒记
                    </button>
                    {markNotice && (
                      <span className="text-[11px] font-medium text-indigo-700">
                        {markNotice}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[var(--ink-secondary)]">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {selectedRoom.locusName}
                    </span>
                    <span className="ml-2">{palaceSceneLabel(selectedRoom.scene)}</span>
                    <span className="ml-2">内容遮挡中，先口述再揭开。</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleReveal}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    揭开核对
                  </button>
                </div>
              )}
            </div>
          )}

          {showGrade && (
            <GradeBar
              clean={cleanCount}
              fuzzy={fuzzyCount}
              busy={ratingBusy}
              notice={gradeNotice}
              onGrade={handleGrade}
            />
          )}
        </>
      )}
    </div>
  );
}