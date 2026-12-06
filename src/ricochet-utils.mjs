// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

/**
 * The entry point of the utilities: dates, texts, numbers, random numbers, noise, complex numbers, identifiers,
 * debounce and throttle, and a few tools for games. They are apart from the kernel (`ricochet.mjs`): an application may use its own utilities,
 * or a library it knows, and never load these.
 *
 * ```javascript
 * import {today, addMonths, clamp, random, debounce} from 'ricochet/ricochet-utils.mjs'
 * ```
 *
 * Their names follow the libraries most developers know: lodash and es-toolkit (`clamp`, `deburr`, `upperFirst`,
 * `uniqueId`, `debounce`), `MathUtils` of Three.js (`lerp`, `damp`, `mapLinear`, `degToRad`), date-fns and
 * `Temporal` for the dates (`addMonths`, `parseDate`, ISO dates). Where the language already does the work, the
 * pages say which native function to use (`structuredClone`, `Intl.NumberFormat`…).
 *
 * Each module stays importable alone (`ricochet/utils/date.mjs`…), and its page of the [API reference](README.md)
 * is the reference.
 *
 * | Export | Module |
 * | --- | --- |
 * | `today`, `localDateTime`, `isValidDate`, `parseDate`, `formatDate`, `toIsoDate`, `fromDate`, `toDate`, `compareDates`, `addDays`, `addMonths`, `addYears`, `differenceInDays`, `dateDifference`, `dayOfWeek`, `startOfWeek`, `startOfMonth`, `isLeapYear`, `getDaysInMonth`, `splitDuration`, `formatDuration`, `convertDate` | [date](date.module.md) |
 * | `deburr`, `foldCase`, `upperFirst`, `truncateMiddle`, `countWords`, `indexesOf`, `urlHost`, `formatNumber` | [string](string.module.md) |
 * | `searchTerms`, `SearchIndex`, `STOP_WORDS_FR`, `STOP_WORDS_EN` | [search](search.module.md) |
 * | `clamp`, `isBetween`, `approxEqual`, `lerp`, `inverseLerp`, `mapLinear`, `damp`, `smoothstep`, `smootherstep`, `cosineInterpolate`, `sigmoid`, `degToRad`, `radToDeg`, `euclideanModulo`, `roundTo`, `splitNumber`, `isPowerOfTwo`, `isNumber`, `toNumber`, `toInteger` | [math](math.module.md) |
 * | `Random`, `random`, `entropy` | [random](random.module.md) |
 * | `PerlinNoise`, `ValueNoise` | [noise](noise.module.md) |
 * | `Complex` | [complex](complex.module.md) |
 * | `djb2`, `djb2String`, `sha256` | [hash](hash.module.md) |
 * | `clearObject`, `removeWhere`, `removeUnordered`, `firstOf` | [collection](collection.module.md) |
 * | `IdGenerator`, `createIdGenerator`, `uniqueId` | [id](id.module.md) |
 * | `debounce`, `throttle`, `promiseState` | [timing](timing.module.md) |
 * | `circlesOverlap`, `rectsOverlap`, `circleRectOverlap`, `pointInCircle`, `pointInRect`, `bounceCircleOnRect` | [geometry](geometry.module.md) |
 * | `SpatialGrid` | [spatial-grid](spatial-grid.module.md) |
 * | `QuadTree` | [quadtree](quadtree.module.md) |
 * | `ObjectPool` | [object-pool](object-pool.module.md) |
 * | `parsePath`, `serializePath`, `pathPoints`, `toAbsolute`, `toRelative`, `roundPath`, `translatePath`, `scalePath`, `rotatePath`, `flipPath`, `reversePath`, `cleanPath`, `insetPath`, `checkIconsetPath` | [svg-path](svg-path.module.md) |
 * | `setupCanvas`, `canvasPoint` | [canvas](canvas.module.md) |
 * | `loadImage`, `loadImages`, `drawImageCentered`, `SpriteAnimation` | [sprites](sprites.module.md) |
 * | `SoundBank` | [sound](sound.module.md) |
 * | `requestGpu`, `resetGpu`, `gpuBuffer`, `configureCanvas` | [gpu](gpu.module.md) |
 *
 * The modules geometry, spatial-grid, quadtree, object-pool, canvas, sprites, sound and gpu are for games and
 * simulations: overlaps of shapes, the neighbours of a point among thousands, objects reused without the garbage
 * collector, a canvas of fixed logical size, images and animations cut from a sheet, sounds played with the Web Audio
 * API, the WebGPU device. They use the browser only when they are
 * called.
 *
 * The utilities for the DOM and the Markdown (`escapeHtml`, `unescapeHtml`, `sanitizeHtml`, `markdownToHtml`…) are
 * part of the kernel: the components use them. They are exported by `ricochet.mjs`.
 *
 * @module ricochet-utils
 * @category entry
 */

export {today, localDateTime, isValidDate, parseDate, formatDate, toIsoDate, fromDate, toDate, compareDates, addDays, addMonths,
  addYears, differenceInDays, dateDifference, dayOfWeek, startOfWeek, startOfMonth, isLeapYear, getDaysInMonth,
  splitDuration, formatDuration, convertDate} from './utils/date.mjs'
export {deburr, foldCase, upperFirst, truncateMiddle, countWords, indexesOf, urlHost, formatNumber} from './utils/string.mjs'
export {searchTerms, SearchIndex, STOP_WORDS_FR, STOP_WORDS_EN} from './utils/search.mjs'
export {clamp, isBetween, approxEqual, lerp, inverseLerp, mapLinear, damp, smoothstep, smootherstep, cosineInterpolate,
  sigmoid, degToRad, radToDeg, euclideanModulo, roundTo, splitNumber, isPowerOfTwo, isNumber, toNumber, toInteger} from './utils/math.mjs'
export {Random, random, entropy} from './utils/random.mjs'
export {PerlinNoise, ValueNoise} from './utils/noise.mjs'
export {Complex} from './utils/complex.mjs'
export {djb2, djb2String, sha256} from './utils/hash.mjs'
export {clearObject, removeWhere, removeUnordered, firstOf} from './utils/collection.mjs'
export {IdGenerator, createIdGenerator, uniqueId} from './utils/id.mjs'
export {debounce, throttle, promiseState} from './utils/timing.mjs'
export {circlesOverlap, rectsOverlap, circleRectOverlap, pointInCircle, pointInRect, bounceCircleOnRect} from './utils/geometry.mjs'
export {SpatialGrid} from './utils/spatial-grid.mjs'
export {QuadTree} from './utils/quadtree.mjs'
export {ObjectPool} from './utils/object-pool.mjs'
export {parsePath, serializePath, pathPoints, toAbsolute, toRelative, roundPath, translatePath, scalePath, rotatePath,
  flipPath, reversePath, cleanPath, insetPath, checkIconsetPath} from './utils/svg-path.mjs'
export {setupCanvas, canvasPoint} from './utils/canvas.mjs'
export {loadImage, loadImages, drawImageCentered, SpriteAnimation} from './utils/sprites.mjs'
export {SoundBank} from './utils/sound.mjs'
export {requestGpu, resetGpu, gpuBuffer, configureCanvas} from './utils/gpu.mjs'
