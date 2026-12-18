"use client";

import {useEffect, useRef} from "react";

// Exact Lucide <Sparkle /> path (24x24 viewBox) to match HeroHeader's red stars
const SPARKLE_SVG_PATH =
	"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z";

const DEFAULT_CRIMSON_RGB = {r: 220, g: 20, b: 60};
const TRAIL_LIFETIME_MS = 180;
const SPAWN_STEP_PX = 14;
const MAX_TRAIL_POINTS = 24;
const MAX_SHOOTING_STARS = 20;

interface RgbColor {
	r: number;
	g: number;
	b: number;
}

interface TrailPoint {
	x: number;
	y: number;
	createdAt: number;
}

interface AmbientStar {
	x: number;
	y: number;
	vx: number;
	vy: number;
	size: number;
	maxOpacity: number;
	rotation: number;
	rotationSpeed: number;
	age: number;
	duration: number;
	twinklePhase: number;
	twinkleSpeed: number;
}

interface ShootingStar {
	startX: number;
	startY: number;
	angle: number;
	distance: number;
	size: number;
	tailLength: number;
	maxOpacity: number;
	age: number;
	duration: number;
}

export interface MouseCursorTrailProps {
	/** Star and trail color; defaults to CSS `--crimson` (#dc143c) */
	color?: string;
	/** Draw a subtle blurred crimson streak trailing behind pointer motion */
	showCometTail?: boolean;
	/** Burst crimson shooting stars radially on mouse click */
	enableClickBurst?: boolean;
	/** Spawn crimson shooting stars along fast mouse sweeps */
	enableSwipeShootingStars?: boolean;
	/** Maximum number of concurrent twinkling trail stars */
	maxStars?: number;
	/** Optional extra classes on the canvas element */
	className?: string;
}

const parseColorToRgb = (color: string): RgbColor => {
	const trimmed = color.trim();

	if (trimmed.startsWith("#")) {
		const hex = trimmed.slice(1);
		if (hex.length === 3) {
			const r = Number.parseInt(hex[0] + hex[0], 16);
			const g = Number.parseInt(hex[1] + hex[1], 16);
			const b = Number.parseInt(hex[2] + hex[2], 16);
			if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
				return {r, g, b};
			}
		} else if (hex.length >= 6) {
			const r = Number.parseInt(hex.slice(0, 2), 16);
			const g = Number.parseInt(hex.slice(2, 4), 16);
			const b = Number.parseInt(hex.slice(4, 6), 16);
			if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
				return {r, g, b};
			}
		}
	}

	const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
	if (rgbMatch) {
		return {
			r: Number.parseInt(rgbMatch[1], 10),
			g: Number.parseInt(rgbMatch[2], 10),
			b: Number.parseInt(rgbMatch[3], 10),
		};
	}

	return DEFAULT_CRIMSON_RGB;
};

const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2;

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

// Mirrors HeroHeader ShootingStarComponent keyframes: [0, 1, 1, 0]
const shootingStarEnvelope = (progress: number): number => {
	if (progress < 0.18) {
		return easeOutCubic(progress / 0.18);
	}
	if (progress <= 0.58) {
		return 1;
	}
	return 1 - easeInOutSine((progress - 0.58) / 0.42);
};

// Mirrors HeroHeader AmbientStarComponent easeInOut fade-in & fade-out
const ambientStarEnvelope = (progress: number): number => {
	if (progress < 0.25) {
		return easeInOutSine(progress / 0.25);
	}
	return 1 - easeInOutSine((progress - 0.25) / 0.75);
};

const drawSparkle = (ctx: CanvasRenderingContext2D, path: Path2D, x: number, y: number, size: number, rotation: number, alpha: number, rgb: RgbColor, glow = false) => {
	if (alpha <= 0.005 || size <= 0.5) return;

	const scale = size / 24;
	const rgba = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;

	ctx.save();
	ctx.translate(x, y);
	if (rotation !== 0) {
		ctx.rotate(rotation);
	}
	ctx.scale(scale, scale);
	ctx.translate(-12, -12);

	if (glow) {
		ctx.shadowColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha * 0.6})`;
		ctx.shadowBlur = 8;
	}

	ctx.fillStyle = rgba;
	ctx.strokeStyle = rgba;
	ctx.lineWidth = 2;
	ctx.lineJoin = "round";
	ctx.lineCap = "round";

	ctx.fill(path);
	ctx.stroke(path);
	ctx.restore();
};

const MouseCursorTrail = ({color, showCometTail = true, enableClickBurst = true, enableSwipeShootingStars = true, maxStars = 65, className = ""}: MouseCursorTrailProps) => {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;

		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
		let prefersReducedMotion = reducedMotionQuery.matches;

		const resolveRgb = (): RgbColor => {
			if (color) return parseColorToRgb(color);
			const cssCrimson = getComputedStyle(document.documentElement).getPropertyValue("--crimson").trim();
			return cssCrimson ? parseColorToRgb(cssCrimson) : DEFAULT_CRIMSON_RGB;
		};

		const rgb = resolveRgb();
		const sparklePath = new Path2D(SPARKLE_SVG_PATH);

		let width = window.innerWidth;
		let height = window.innerHeight;
		let dpr = Math.min(window.devicePixelRatio || 1, 2);

		const trailPoints: TrailPoint[] = [];
		const ambientStars: AmbientStar[] = [];
		const shootingStars: ShootingStar[] = [];

		let rafId: number | null = null;
		let lastFrameTime = 0;

		let lastPointer: {x: number; y: number; time: number} | null = null;
		let distanceCarry = 0;
		let lastSwipeStarTime = 0;

		const resizeCanvas = () => {
			dpr = Math.min(window.devicePixelRatio || 1, 2);
			width = window.innerWidth;
			height = window.innerHeight;

			canvas.width = Math.floor(width * dpr);
			canvas.height = Math.floor(height * dpr);
			canvas.style.width = `${width}px`;
			canvas.style.height = `${height}px`;

			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		};

		const spawnAmbientStar = (x: number, y: number, inheritVx = 0, inheritVy = 0) => {
			if (ambientStars.length >= maxStars) {
				ambientStars.shift();
			}

			const scatterRadius = Math.random() * 8;
			const scatterAngle = Math.random() * Math.PI * 2;
			const baseScale = Math.random() * 0.65 + 0.4; // Matches HeroHeader w-4 h-4 * (0.4..1.05)

			ambientStars.push({
				x: x + Math.cos(scatterAngle) * scatterRadius,
				y: y + Math.sin(scatterAngle) * scatterRadius,
				vx: inheritVx * (0.04 + Math.random() * 0.05) + (Math.random() - 0.5) * 32,
				vy: inheritVy * (0.04 + Math.random() * 0.05) + (Math.random() - 0.35) * 32,
				size: 16 * baseScale,
				maxOpacity: Math.random() * 0.45 + 0.35, // Matches HeroHeader 0.3..0.8
				rotation: (Math.random() - 0.5) * 0.5,
				rotationSpeed: (Math.random() - 0.5) * 1.4,
				age: 0,
				duration: 0.55 + Math.random() * 0.55,
				twinklePhase: Math.random() * Math.PI * 2,
				twinkleSpeed: 7 + Math.random() * 7,
			});
		};

		const spawnShootingStar = (x: number, y: number, angle: number, distanceMin: number, distanceRange: number) => {
			if (shootingStars.length >= MAX_SHOOTING_STARS) {
				shootingStars.shift();
			}

			const sizeScale = Math.random() * 0.45 + 0.65; // Matches HeroHeader w-5 h-5 * (0.65..1.1)

			shootingStars.push({
				startX: x,
				startY: y,
				angle,
				distance: distanceMin + Math.random() * distanceRange,
				size: 20 * sizeScale,
				tailLength: 50 + Math.random() * 35, // Matches HeroHeader w-20 (~80px) gradient tail
				maxOpacity: 0.85 + Math.random() * 0.15,
				age: 0,
				duration: 0.42 + Math.random() * 0.26,
			});
		};

		const drawCometTrail = (now: number) => {
			if (!showCometTail || trailPoints.length < 2) return;

			ctx.save();
			ctx.lineCap = "round";
			ctx.lineJoin = "round";

			for (let i = 1; i < trailPoints.length; i++) {
				const prev = trailPoints[i - 1];
				const curr = trailPoints[i];
				const segDx = curr.x - prev.x;
				const segDy = curr.y - prev.y;

				// Avoid connecting across sudden cursor jumps (e.g. re-entering viewport)
				if (segDx * segDx + segDy * segDy > 140 * 140) continue;

				const ageRatio = Math.min(1, 1 - (now - curr.createdAt) / TRAIL_LIFETIME_MS);
				if (ageRatio <= 0) continue;

				const progress = i / (trailPoints.length - 1);
				const strength = ageRatio * progress;

				// Soft blurred halo pass (mirrors blur-[1px] on HeroHeader shooting star tail)
				ctx.beginPath();
				ctx.moveTo(prev.x, prev.y);
				ctx.lineTo(curr.x, curr.y);
				ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${strength * 0.18})`;
				ctx.lineWidth = 1.2 + strength * 3.8;
				ctx.stroke();

				// Crisp inner crimson streak
				ctx.beginPath();
				ctx.moveTo(prev.x, prev.y);
				ctx.lineTo(curr.x, curr.y);
				ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${strength * 0.5})`;
				ctx.lineWidth = 0.5 + strength * 1.4;
				ctx.stroke();
			}

			ctx.restore();
		};

		const drawShootingStar = (star: ShootingStar) => {
			const progress = Math.min(Math.max(star.age / star.duration, 0), 1);
			const envelope = shootingStarEnvelope(progress);
			if (envelope <= 0.005) return;

			const traveled = easeOutCubic(progress) * star.distance;
			const dirX = Math.cos(star.angle);
			const dirY = Math.sin(star.angle);

			const headX = star.startX + dirX * traveled;
			const headY = star.startY + dirY * traveled;

			const visibleTail = Math.min(traveled + 8, star.tailLength * (0.45 + 0.55 * envelope));
			const tailX = headX - dirX * visibleTail;
			const tailY = headY - dirY * visibleTail;

			const alpha = envelope * star.maxOpacity;

			if (visibleTail > 2) {
				ctx.save();
				ctx.lineCap = "round";

				// Blurred outer crimson gradient glow
				const glowGrad = ctx.createLinearGradient(headX, headY, tailX, tailY);
				glowGrad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha * 0.35})`);
				glowGrad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);

				ctx.beginPath();
				ctx.moveTo(headX, headY);
				ctx.lineTo(tailX, tailY);
				ctx.strokeStyle = glowGrad;
				ctx.lineWidth = 4.2;
				ctx.stroke();

				// Core crimson gradient tail (h-0.5 bg-linear-to-r from-crimson to-transparent)
				const coreGrad = ctx.createLinearGradient(headX, headY, tailX, tailY);
				coreGrad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha * 0.95})`);
				coreGrad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);

				ctx.beginPath();
				ctx.moveTo(headX, headY);
				ctx.lineTo(tailX, tailY);
				ctx.strokeStyle = coreGrad;
				ctx.lineWidth = 1.8;
				ctx.stroke();
				ctx.restore();
			}

			drawSparkle(ctx, sparklePath, headX, headY, star.size * envelope, star.angle, alpha, rgb, true);
		};

		const animate = (now: number) => {
			const dt = lastFrameTime ? Math.max(0, Math.min((now - lastFrameTime) / 1000, 0.05)) : 1 / 60;
			lastFrameTime = now;

			ctx.clearRect(0, 0, width, height);

			// Prune expired comet trail points
			while (trailPoints.length > 0 && now - trailPoints[0].createdAt > TRAIL_LIFETIME_MS) {
				trailPoints.shift();
			}

			drawCometTrail(now);

			// Update and draw ambient twinkling stars
			const drag = Math.exp(-2.8 * dt);
			for (let i = ambientStars.length - 1; i >= 0; i--) {
				const star = ambientStars[i];
				star.age += dt;
				if (star.age >= star.duration) {
					ambientStars.splice(i, 1);
					continue;
				}

				star.vx *= drag;
				star.vy *= drag;
				star.x += star.vx * dt;
				star.y += star.vy * dt;
				star.rotation += star.rotationSpeed * dt;

				const progress = Math.min(Math.max(star.age / star.duration, 0), 1);
				const envelope = ambientStarEnvelope(progress);
				const twinkle = 0.85 + 0.15 * Math.sin(star.age * star.twinkleSpeed + star.twinklePhase);
				const alpha = envelope * star.maxOpacity * twinkle;
				const currentSize = star.size * (0.45 + 0.55 * envelope);

				drawSparkle(ctx, sparklePath, star.x, star.y, currentSize, star.rotation, alpha, rgb);
			}

			// Update and draw shooting stars
			for (let i = shootingStars.length - 1; i >= 0; i--) {
				const star = shootingStars[i];
				star.age += dt;
				if (star.age >= star.duration) {
					shootingStars.splice(i, 1);
					continue;
				}

				drawShootingStar(star);
			}

			// Pause RAF loop cleanly when idle
			if (trailPoints.length === 0 && ambientStars.length === 0 && shootingStars.length === 0) {
				rafId = null;
				lastFrameTime = 0;
				return;
			}

			rafId = requestAnimationFrame(animate);
		};

		const startLoop = () => {
			if (rafId !== null) return;
			lastFrameTime = 0;
			rafId = requestAnimationFrame(animate);
		};

		const handlePointerMove = (e: PointerEvent) => {
			if (prefersReducedMotion || e.pointerType === "touch") return;

			const now = performance.now();
			const x = e.clientX;
			const y = e.clientY;

			if (showCometTail) {
				trailPoints.push({x, y, createdAt: now});
				if (trailPoints.length > MAX_TRAIL_POINTS) {
					trailPoints.shift();
				}
			}

			if (lastPointer && now - lastPointer.time < 120) {
				const dx = x - lastPointer.x;
				const dy = y - lastPointer.y;
				const dist = Math.hypot(dx, dy);
				const elapsedSec = Math.max((now - lastPointer.time) / 1000, 0.004);
				const vx = dx / elapsedSec;
				const vy = dy / elapsedSec;
				const speed = dist / elapsedSec;

				distanceCarry += dist;

				let spawned = 0;
				while (distanceCarry >= SPAWN_STEP_PX && spawned < 5) {
					distanceCarry -= SPAWN_STEP_PX;
					const t = dist > 0 ? Math.max(0, 1 - distanceCarry / dist) : 1;
					const sx = lastPointer.x + dx * t;
					const sy = lastPointer.y + dy * t;
					spawnAmbientStar(sx, sy, vx, vy);
					spawned++;
				}

				if (distanceCarry > SPAWN_STEP_PX * 2) {
					distanceCarry = 0;
				}

				if (enableSwipeShootingStars && speed > 950 && now - lastSwipeStarTime > 140) {
					lastSwipeStarTime = now;
					const motionAngle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.45;
					spawnShootingStar(x, y, motionAngle, 95, 95);
				}
			} else {
				distanceCarry = 0;
				spawnAmbientStar(x, y);
			}

			lastPointer = {x, y, time: now};
			startLoop();
		};

		const handlePointerDown = (e: PointerEvent) => {
			if (prefersReducedMotion || !enableClickBurst || e.pointerType === "touch") return;

			const x = e.clientX;
			const y = e.clientY;
			const burstCount = 5;
			const baseAngle = Math.random() * Math.PI * 2;

			for (let i = 0; i < burstCount; i++) {
				const angle = baseAngle + (i * Math.PI * 2) / burstCount + (Math.random() - 0.5) * 0.35;
				spawnShootingStar(x, y, angle, 70, 90);
			}

			for (let i = 0; i < 6; i++) {
				const angle = Math.random() * Math.PI * 2;
				const burstSpeed = 240 + Math.random() * 260;
				spawnAmbientStar(x, y, Math.cos(angle) * burstSpeed, Math.sin(angle) * burstSpeed);
			}

			startLoop();
		};

		const handlePointerReset = () => {
			lastPointer = null;
			distanceCarry = 0;
		};

		const handleMotionPreferenceChange = (event: MediaQueryListEvent) => {
			prefersReducedMotion = event.matches;
			if (prefersReducedMotion) {
				trailPoints.length = 0;
				ambientStars.length = 0;
				shootingStars.length = 0;
				ctx.clearRect(0, 0, width, height);
				if (rafId !== null) {
					cancelAnimationFrame(rafId);
					rafId = null;
					lastFrameTime = 0;
				}
			}
		};

		resizeCanvas();

		window.addEventListener("resize", resizeCanvas, {passive: true});
		window.addEventListener("pointermove", handlePointerMove, {passive: true});
		window.addEventListener("pointerdown", handlePointerDown, {passive: true});
		window.addEventListener("blur", handlePointerReset);
		document.addEventListener("mouseleave", handlePointerReset);
		reducedMotionQuery.addEventListener("change", handleMotionPreferenceChange);

		return () => {
			window.removeEventListener("resize", resizeCanvas);
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerdown", handlePointerDown);
			window.removeEventListener("blur", handlePointerReset);
			document.removeEventListener("mouseleave", handlePointerReset);
			reducedMotionQuery.removeEventListener("change", handleMotionPreferenceChange);

			if (rafId !== null) {
				cancelAnimationFrame(rafId);
				rafId = null;
			}
		};
	}, [color, showCometTail, enableClickBurst, enableSwipeShootingStars, maxStars]);

	return (
		<canvas
			ref={canvasRef}
			aria-hidden="true"
			className={`fixed inset-0 pointer-events-none z-50 block w-full h-full ${className}`}
		/>
	);
};

export default MouseCursorTrail;
