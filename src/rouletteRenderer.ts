import type { Camera } from './camera';
import {
  canvasHeight,
  canvasWidth,
  DOT,
  DOT_FONT_FAMILY,
  initialZoom,
  NAME_FONT_FAMILY,
  NUMBER_FONT_FAMILY,
  Themes,
  UI_FONT_FAMILY,
  WINNER_NAME_FONT_FAMILY,
} from './data/constants';
import type { StageDef } from './data/maps';
import { getDotMarble } from './dotMarble';
import { getNanwonyBall, getNanwonyBalls, loadNanwonyBalls } from './nanwonyBall';

// 시제품 확인용: 콘솔에서 21가지를 꺼내 볼 수 있게 열어 둔다
(globalThis as any).__nanwonyBalls = getNanwonyBalls;

// 공 그림: 난워니 구독 퍼스나콘 11장(src/nanwonyBall.ts). 이름마다 하나가 정해지고 같은 이름은 항상 같은 공.
// 그림을 불러오기 전이거나 못 불러오면 도트 공을 쓴다.
import type { GameObject } from './gameObject';
import type { Marble } from './marble';
import type { ParticleManager } from './particleManager';
import type { ColorTheme } from './types/ColorTheme';
import type { MapEntityState } from './types/MapEntity.type';
import type { VectorLike } from './types/VectorLike';
import type { UIObject } from './UIObject';

export type RenderParameters = {
  camera: Camera;
  stage: StageDef;
  entities: MapEntityState[];
  marbles: Marble[];
  winners: Marble[];
  particleManager: ParticleManager;
  effects: GameObject[];
  winnerRank: number;
  winner: Marble | null;
  size: VectorLike;
  theme: ColorTheme;
  interpolation: number;
};

const MAX_DISPLAY_WIDTH = 1920;
// 타이머 상자와 당첨 상자 사이를 더 띄우는 거리(CSS px)
const WINNER_PANEL_DROP = 16;

/** 큰 화면 배율(2026-12-01, index.html의 작은 스크립트가 max(1, 창 폭 / 1920)으로 넣음). 1920 이하 화면은 1 */
function uiScale(): number {
  return (globalThis as { __uiScale?: number }).__uiScale || 1;
}

/** 타이머 설정 상자를 1.15배 더 키운 비율(assets/style.scss, 751px 넘는 화면만). 당첨 상자 폭은 이 값으로 나눠 그대로 둔다 */
function timerExtraScale(): number {
  return typeof matchMedia === 'function' && matchMedia('(min-width: 751px)').matches ? 1.15 : 1;
}
export class RouletteRenderer {
  protected _canvas!: HTMLCanvasElement;
  protected _sceneCanvas!: HTMLCanvasElement;
  protected ctx!: CanvasRenderingContext2D;
  private _displayCtx!: CanvasRenderingContext2D;
  public sizeFactor = 1;

  protected _theme: ColorTheme = Themes.dark;
  get width() {
    return this._sceneCanvas.width;
  }

  get height() {
    return this._sceneCanvas.height;
  }

  get canvas() {
    return this._canvas;
  }

  set theme(value: ColorTheme) {
    this._theme = value;
  }

  async init() {
    await this._load();

    this._canvas = document.createElement('canvas');
    this._canvas.width = canvasWidth;
    this._canvas.height = canvasHeight;
    this._displayCtx = this._canvas.getContext('2d', {
      alpha: false,
    }) as CanvasRenderingContext2D;

    this._sceneCanvas = document.createElement('canvas');
    this._sceneCanvas.width = canvasWidth;
    this._sceneCanvas.height = canvasHeight;
    this.ctx = this._sceneCanvas.getContext('2d', {
      alpha: false,
    }) as CanvasRenderingContext2D;

    document.body.appendChild(this._canvas);

    const resizing = (entries?: ResizeObserverEntry[]) => {
      const realSize = entries ? entries[0].contentRect : this._canvas.getBoundingClientRect();
      if (realSize.width <= 0 || realSize.height <= 0) return;

      // 큰 화면 배율만큼 장면 캔버스를 좁혀서 캔버스에 그리는 미니맵·순위·당첨 상자를 같이 키운다(2026-12-01)
      const width = Math.max(realSize.width / 2, 640) / uiScale();
      const height = (width / realSize.width) * realSize.height;
      this._sceneCanvas.width = width;
      this._sceneCanvas.height = height;
      this.sizeFactor = width / realSize.width;

      const displayWidth = Math.min(realSize.width, MAX_DISPLAY_WIDTH);
      this._canvas.width = displayWidth;
      this._canvas.height = (displayWidth / realSize.width) * realSize.height;
    };

    const resizeObserver = new ResizeObserver(resizing);

    resizeObserver.observe(this._canvas);
    resizing();
  }

  /**
   * Request the web-font glyphs for these names ahead of time. The winner name and rank list fonts are
   * served in pieces by character, so without this the winner name is first drawn in a fallback font
   * and switches a moment later. Fire-and-forget; drawing never waits for it.
   */
  preloadNameFonts(names: string[]) {
    if (typeof document === 'undefined' || !document.fonts) return;
    const glyphs = Array.from(new Set(Array.from(names.join('')))).join('');
    if (!glyphs) return;
    for (const font of [`400 12px ${NAME_FONT_FAMILY}`, `700 12px ${NAME_FONT_FAMILY}`, `48px ${WINNER_NAME_FONT_FAMILY}`]) {
      document.fonts.load(font, glyphs).catch(() => {});
    }
  }

  private async _load(): Promise<void> {
    await loadNanwonyBalls(); // 11장을 경기 전에 한 번만 불러와 다듬어 둔다(못 불러오면 도트 공)
    // 캔버스에 쓰는 웹폰트를 미리 요청해 둔다. 기다리지는 않는다(늦게 오면 그때부터 그 글꼴로 그려진다).
    if (typeof document !== 'undefined' && document.fonts) {
      for (const font of [
        `400 12px ${NAME_FONT_FAMILY}`,
        `700 12px ${NAME_FONT_FAMILY}`,
        `700 12px ${DOT_FONT_FAMILY}`,
        `8px ${NUMBER_FONT_FAMILY}`,
        `48px ${WINNER_NAME_FONT_FAMILY}`,
      ]) {
        document.fonts.load(font, '당첨 0123#').catch(() => {});
      }
    }
  }

  private marbleSkin(name: string, hue: number): CanvasImageSource | undefined {
    return getNanwonyBall(name) ?? getDotMarble(name, hue);
  }

  protected onBeforeEntities(): void {}
  protected onAfterScene(): void {}
  render(renderParameters: RenderParameters, uiObjects: UIObject[]) {
    this._theme = renderParameters.theme;
    this.ctx.fillStyle = this._theme.background;
    this.ctx.fillRect(0, 0, this._sceneCanvas.width, this._sceneCanvas.height);

    this.ctx.save();
    this.ctx.scale(initialZoom, initialZoom);
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'top';
    this.ctx.font = `400 0.4pt ${UI_FONT_FAMILY}`;
    this.ctx.lineWidth = 3 / (renderParameters.camera.zoom + initialZoom);
    let marbleTransform: DOMMatrix | null = null;
    renderParameters.camera.renderScene(this.ctx, () => {
      this.onBeforeEntities();
      this.renderEntities(renderParameters.entities);
      this.renderEffects(renderParameters);
      marbleTransform = this.ctx.getTransform();
    });
    this.ctx.restore();
    this.onAfterScene();

    // Keep the map at scene resolution, but draw marbles and UI at display resolution.
    this._displayCtx.drawImage(this._sceneCanvas, 0, 0, this._canvas.width, this._canvas.height);
    const displayScale = this._canvas.width / this._sceneCanvas.width;
    if (marbleTransform) {
      const transform: DOMMatrix = marbleTransform;
      this._displayCtx.save();
      this._displayCtx.setTransform(
        transform.a * displayScale,
        transform.b * displayScale,
        transform.c * displayScale,
        transform.d * displayScale,
        transform.e * displayScale,
        transform.f * displayScale
      );
      this.renderMarbles(renderParameters, this._displayCtx);
      this._displayCtx.restore();
    }

    this._displayCtx.save();
    this._displayCtx.scale(displayScale, displayScale);
    uiObjects.forEach((obj) =>
      obj.render(this._displayCtx, renderParameters, this._sceneCanvas.width, this._sceneCanvas.height)
    );
    renderParameters.particleManager.render(this._displayCtx);
    this._displayCtx.restore();

    this.renderWinner(renderParameters, this._displayCtx, this._canvas.width, this._canvas.height);
  }

  private renderEntities(entities: MapEntityState[]) {
    this.ctx.save();
    entities.forEach((entity) => {
      const transform = this.ctx.getTransform();
      this.ctx.translate(entity.x, entity.y);
      this.ctx.rotate(entity.angle);
      const ownColor = DOT.neonAll ? undefined : entity.shape.color;
      this.ctx.fillStyle = ownColor ?? this._theme.entity[entity.shape.type].fill;
      this.ctx.strokeStyle = ownColor ?? this._theme.entity[entity.shape.type].outline;
      this.ctx.shadowBlur = this._theme.entity[entity.shape.type].bloomRadius;
      this.ctx.shadowColor =
        (DOT.neonAll ? undefined : entity.shape.bloomColor ?? entity.shape.color) ?? this._theme.entity[entity.shape.type].bloom;
      const shape = entity.shape;
      switch (shape.type) {
        case 'polyline':
          if (shape.points.length > 0) {
            this.ctx.beginPath();
            this.ctx.moveTo(shape.points[0][0], shape.points[0][1]);
            for (let i = 1; i < shape.points.length; i++) {
              this.ctx.lineTo(shape.points[i][0], shape.points[i][1]);
            }
            this.ctx.stroke();
          }
          break;
        case 'box': {
          const w = shape.width * 2;
          const h = shape.height * 2;
          this.ctx.rotate(shape.rotation);
          this.ctx.fillRect(-w / 2, -h / 2, w, h);
          this.ctx.strokeRect(-w / 2, -h / 2, w, h);
          break;
        }
        case 'circle':
          this.ctx.beginPath();
          this.ctx.arc(0, 0, shape.radius, 0, Math.PI * 2, false);
          this.ctx.stroke();
          break;
      }

      this.ctx.setTransform(transform);
    });
    this.ctx.restore();
  }

  private renderEffects({ effects, camera }: RenderParameters) {
    effects.forEach((effect) => effect.render(this.ctx, camera.zoom * initialZoom, this._theme));
  }

  private renderMarbles({ marbles, camera, winnerRank, winners, size, interpolation }: RenderParameters, ctx: CanvasRenderingContext2D) {
    const winnerIndex = winnerRank - winners.length;

    const viewPort = { x: camera.x, y: camera.y, w: size.x, h: size.y, zoom: camera.zoom * initialZoom };
    marbles.forEach((marble, i) => {
      marble.render(
        ctx,
        camera.zoom * initialZoom,
        i === winnerIndex,
        false,
        this.marbleSkin(marble.name, marble.hue),
        viewPort,
        this._theme,
        interpolation
      );
    });
  }

  private renderWinner(
    { winner, theme }: RenderParameters,
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
  ) {
    if (!winner) return;
    const canvasRect = this._canvas.getBoundingClientRect();
    const timerRect = document.getElementById('resultTimerOverlay')?.getBoundingClientRect();
    if (!timerRect || canvasRect.width <= 0) return;

    const cssScale = width / canvasRect.width;
    const settingsRect = document.getElementById('settings')?.getBoundingClientRect();
    const settingsTop = settingsRect?.height ? settingsRect.top : canvasRect.bottom - 150;
    const roomBelowTimer = (settingsTop - timerRect.bottom - 30 - WINNER_PANEL_DROP) / (156 * uiScale());
    const winnerScale = Math.max(1, Math.min(2, canvasRect.width / 960, roomBelowTimer));
    const panelWidth = Math.min((timerRect.width / timerExtraScale()) * winnerScale * cssScale, width - 32 * cssScale);
    const panelX = (timerRect.left + timerRect.width / 2 - canvasRect.left) * cssScale - panelWidth / 2;
    const panelY = (timerRect.bottom - canvasRect.top + 14 + WINNER_PANEL_DROP) * cssScale;
    const panelHeight = Math.min(156 * uiScale() * winnerScale * cssScale, height - panelY - 16 * cssScale);
    if (panelHeight < 72 * cssScale) return;

    ctx.save();
    ctx.fillStyle = theme.winnerBackground;
    ctx.fillRect(panelX, panelY, panelWidth, panelHeight);
    // 모서리가 한 칸 비는 십자 모양 도트 테두리
    const edge = Math.max(2, Math.round(3 * winnerScale * cssScale));
    ctx.fillStyle = DOT.winBorder;
    ctx.fillRect(panelX, panelY - edge, panelWidth, edge);
    ctx.fillRect(panelX, panelY + panelHeight, panelWidth, edge);
    ctx.fillRect(panelX - edge, panelY, edge, panelHeight);
    ctx.fillRect(panelX + panelWidth, panelY, edge, panelHeight);

    // Keep enlarged pixel art crisp; smooth only when shrinking a source image.
    const marbleImage = this.marbleSkin(winner.name, winner.hue) as HTMLImageElement | HTMLCanvasElement | undefined;
    const marbleSize = Math.min(92 * winnerScale * cssScale, panelHeight * .54);
    const nameCenterY = panelY + panelHeight * .7;
    const marbleCenterY = nameCenterY;

    const textWidth = Math.max(1, panelWidth - marbleSize - 54 * winnerScale * cssScale);
    const sidePadding = 18 * winnerScale * cssScale;
    const nameGap = 18 * winnerScale * cssScale;
    // '당첨' 글자는 상자 정가운데
    const panelCenterX = panelX + panelWidth / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.min(36 * winnerScale * cssScale, panelHeight * .24)}px ${DOT_FONT_FAMILY}`;
    const labelShadow = Math.max(1, Math.round(3 * winnerScale * cssScale));
    const labelY = panelY + panelHeight * .28;
    ctx.fillStyle = DOT.winShadow;
    ctx.fillText('당 첨', panelCenterX + labelShadow, labelY + labelShadow);
    ctx.fillStyle = DOT.winText;
    ctx.fillText('당 첨', panelCenterX, labelY);

    const characters = Array.from(winner.name);
    const maxNameSize = Math.min(58 * winnerScale * cssScale, panelHeight * .37);
    const nameBlockHeight = panelHeight * .46;
    let nameLines = [winner.name];
    let nameSize = 0;
    for (let lineCount = 1; lineCount <= Math.min(3, characters.length); lineCount++) {
      const lines = Array.from({ length: lineCount }, (_, index) =>
        characters.slice(Math.floor(index * characters.length / lineCount), Math.floor((index + 1) * characters.length / lineCount)).join('')
      );
      let candidateSize = Math.min(maxNameSize, nameBlockHeight / (lineCount * 1.08));
      ctx.font = `${candidateSize}px ${WINNER_NAME_FONT_FAMILY}`;
      const widestLine = Math.max(...lines.map((line) => ctx.measureText(line).width));
      candidateSize *= Math.min(1, textWidth / Math.max(1, widestLine));
      if (candidateSize > nameSize) {
        nameLines = lines;
        nameSize = candidateSize;
      }
    }
    ctx.font = `${nameSize}px ${WINNER_NAME_FONT_FAMILY}`;
    // [이름 + 간격 + 공]을 한 묶음으로 보고 상자 가운데에 둔다(줄인 글자 크기로 잰 실제 이름 폭 기준)
    const nameWidth = Math.min(textWidth, Math.max(...nameLines.map((line) => ctx.measureText(line).width)));
    const groupWidth = nameWidth + nameGap + marbleSize;
    const groupLeft = Math.max(panelX + sidePadding, panelCenterX - groupWidth / 2);
    const textCenterX = groupLeft + nameWidth / 2;
    const marbleCenterX = groupLeft + nameWidth + nameGap + marbleSize / 2;

    if (marbleImage) {
      ctx.imageSmoothingEnabled = true;  // 다듬어 둔 큰 그림이라 부드럽게 줄이거나 늘려도 또렷하다
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        marbleImage,
        marbleCenterX - marbleSize / 2,
        marbleCenterY - marbleSize / 2,
        marbleSize,
        marbleSize
      );
    } else {
      ctx.beginPath();
      ctx.arc(marbleCenterX, marbleCenterY, marbleSize / 2, 0, Math.PI * 2);
      ctx.fillStyle = `hsl(${winner.hue} 100% ${theme.marbleLightness})`;
      ctx.fill();
    }

    // 난워니 판: 당첨 상자 안 이름은 색 판의 밝은 글자색(그림자 없음, 2026-11-18부터)
    const lineHeight = nameSize * 1.08;
    nameLines.forEach((line, index) => {
      const lineY = nameCenterY + (index - (nameLines.length - 1) / 2) * lineHeight;
      ctx.fillStyle = DOT.winName;
      ctx.fillText(line, textCenterX, lineY);
    });
    ctx.restore();
  }
}
