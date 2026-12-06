import type {
  ArticleAsset,
  StoryboardHandoff,
  StoryboardHandoffInlineAsset,
  StoryboardHandoffScene,
  StudioPacketSummary,
} from './types';

function toInlineAsset(asset: ArticleAsset): StoryboardHandoffInlineAsset {
  return {
    assetId: asset.assetId,
    kind: asset.kind,
    title: asset.title,
    ...(asset.language ? { language: asset.language } : {}),
    hash: asset.hash,
    content: asset.content,
  };
}

/**
 * Pure isomorphic compiler that turns a parsed StudioPacketSummary into
 * the canonical `.studio-handoff/storyboard.json` handoff contract.
 * Free of Node-only imports so both server exporters and browser copy buttons can call it.
 */
export function buildStoryboardHandoff(packet: StudioPacketSummary): StoryboardHandoff {
  const sb = packet.storyboard;
  const assetById = new Map<string, ArticleAsset>(
    (sb?.articleAssets ?? []).map((asset) => [asset.assetId, asset])
  );

  const orderedScenes = [...(sb?.scenes ?? [])].sort((a, b) => a.order - b.order);

  const scenes: StoryboardHandoffScene[] = orderedScenes.map((scene) => {
    const sourceAssetObj = scene.resolvedSourceAssetId
      ? assetById.get(scene.resolvedSourceAssetId)
      : undefined;
    const articleRefObj = scene.resolvedArticleRefId
      ? assetById.get(scene.resolvedArticleRefId)
      : undefined;

    const uniqueAssets: StoryboardHandoffInlineAsset[] = [];
    const seenAssetIds = new Set<string>();
    for (const candidate of [sourceAssetObj, articleRefObj]) {
      if (candidate && !seenAssetIds.has(candidate.assetId)) {
        seenAssetIds.add(candidate.assetId);
        uniqueAssets.push(toInlineAsset(candidate));
      }
    }

    // Prefer inline code/Mermaid asset from source_asset, else code/Mermaid from article_ref, else fallback
    let primaryAssetObj: ArticleAsset | undefined =
      sourceAssetObj && (sourceAssetObj.kind === 'code' || sourceAssetObj.kind === 'mermaid')
        ? sourceAssetObj
        : undefined;
    if (
      !primaryAssetObj &&
      articleRefObj &&
      (articleRefObj.kind === 'code' || articleRefObj.kind === 'mermaid')
    ) {
      primaryAssetObj = articleRefObj;
    }
    if (!primaryAssetObj) {
      primaryAssetObj = sourceAssetObj ?? articleRefObj;
    }

    return {
      id: scene.id,
      order: scene.order,
      heading: scene.heading,
      type: scene.type,
      articleRef: scene.articleRef,
      resolvedArticleRefId: scene.resolvedArticleRefId,
      targetSec: scene.targetSec,
      estimatedSec: scene.estimatedSec,
      narrationMarkdown: scene.narrationMarkdown,
      narrationText: scene.narrationText,
      anchors: scene.anchors,
      visual: {
        layout: scene.visual.layout,
        sourceAsset: scene.visual.sourceAsset,
        resolvedSourceAssetId: scene.resolvedSourceAssetId,
        steps: scene.visual.steps.map((step) => ({
          at: step.at,
          atSec: step.atSec,
          action: step.action,
          target: step.target,
        })),
        codeHighlight: scene.visual.codeHighlight,
        audioSfx: scene.visual.audioSfx,
      },
      articleAsset: primaryAssetObj ? toInlineAsset(primaryAssetObj) : null,
      referencedAssets: uniqueAssets,
    };
  });

  return {
    version: 1,
    slug: packet.slug,
    title: packet.title,
    stage: packet.stage,
    redactionProfile: packet.redactionProfile,
    generatedAt: new Date().toISOString(),
    sourceHash: sb?.scriptSourceHash ?? '',
    targetTotalSec: sb?.targetTotalSec ?? packet.targetTotalSec ?? 0,
    estimatedTotalSec: sb?.estimatedTotalSec ?? 0,
    workspace: {
      subpath: packet.workspace.subpath,
      tracks: [...packet.workspace.tracks],
    },
    scenes,
  };
}
