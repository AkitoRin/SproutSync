/**
 * 零依赖轻量级 ISO/IEC 18004 二维码（Byte 模式，Version 1–6，纠错等级 M）纯 SVG 生成器
 * 支持最高 106 字节 UTF-8/ASCII 内容（61 字节 sproutsync://web-login?ticket=... 完美命中 V5-M），
 * 生成矢量 SVG Data URI，可在 H5 网页端与微信小程序高清渲染并被微信原生扫一扫可靠识别。
 */

// GF(256) 对数/反对数表（本原多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11D）
const EXP = new Uint8Array(512)
const LOG = new Uint8Array(256)
;(function initGf() {
	let v = 1
	for (let i = 0; i < 255; i++) {
		EXP[i] = v
		LOG[v] = i
		v <<= 1
		if (v & 0x100) v ^= 0x11d
	}
	for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]
})()

function gfMul(a, b) {
	return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]
}

function rsGeneratorPoly(degree) {
	let poly = [1]
	for (let i = 0; i < degree; i++) {
		const next = new Array(poly.length + 1).fill(0)
		const factor = EXP[i]
		for (let j = 0; j < poly.length; j++) {
			next[j] ^= poly[j]
			next[j + 1] ^= gfMul(poly[j], factor)
		}
		poly = next
	}
	return poly
}

function rsComputeEc(data, ecLen) {
	const gen = rsGeneratorPoly(ecLen)
	const buf = new Uint8Array(data.length + ecLen)
	buf.set(data)
	for (let i = 0; i < data.length; i++) {
		const coef = buf[i]
		if (coef !== 0) {
			for (let j = 1; j < gen.length; j++) {
				buf[i + j] ^= gfMul(gen[j], coef)
			}
		}
	}
	return buf.slice(data.length)
}

// Version 1–6 (EC Level M) 规范参数：[version, size, totalDataBytes, blocks, ecPerBlock, alignmentCenters]
const VERSION_M = [
	[1, 21, 16, 1, 10, []],
	[2, 25, 28, 1, 16, [6, 18]],
	[3, 29, 44, 1, 26, [6, 22]],
	[4, 33, 64, 2, 18, [6, 26]],
	[5, 37, 86, 2, 24, [6, 30]],
	[6, 41, 108, 4, 16, [6, 34]]
]

// EC Level M (00) + Mask 0..7 的 15 位格式信息（已含 BCH(15,5) 与掩码 0x5412 异或）
const FORMAT_BITS_M = [
	0x5412, 0x5125, 0x5e7c, 0x5b4b,
	0x45f9, 0x40ce, 0x4f97, 0x4aa0
]

function encodeUtf8Bytes(str) {
	const out = []
	for (let i = 0; i < str.length; i++) {
		const c = str.charCodeAt(i)
		if (c < 0x80) out.push(c)
		else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f))
		else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
	}
	return out
}

function buildCodewords(bytes, totalDataBytes, blocks, ecPerBlock) {
	const bits = []
	const pushBits = (val, len) => {
		for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1)
	}
	// Byte mode (0100) + 8-bit length (Version 1-9)
	pushBits(0b0100, 4)
	pushBits(bytes.length, 8)
	for (const b of bytes) pushBits(b, 8)

	const totalBits = totalDataBytes * 8
	const term = Math.min(4, totalBits - bits.length)
	pushBits(0, term)
	while (bits.length % 8 !== 0) bits.push(0)

	const dataBytes = []
	for (let i = 0; i < bits.length; i += 8) {
		let byte = 0
		for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]
		dataBytes.push(byte)
	}
	const pads = [0xec, 0x11]
	let padIdx = 0
	while (dataBytes.length < totalDataBytes) {
		dataBytes.push(pads[padIdx & 1])
		padIdx++
	}

	// 均分块（Version 1-6 Level M 所有块长度均匀）
	const blockSize = totalDataBytes / blocks
	const dataBlocks = []
	const ecBlocks = []
	for (let b = 0; b < blocks; b++) {
		const slice = dataBytes.slice(b * blockSize, (b + 1) * blockSize)
		dataBlocks.push(slice)
		ecBlocks.push(rsComputeEc(slice, ecPerBlock))
	}

	const finalBytes = []
	for (let i = 0; i < blockSize; i++) {
		for (let b = 0; b < blocks; b++) finalBytes.push(dataBlocks[b][i])
	}
	for (let i = 0; i < ecPerBlock; i++) {
		for (let b = 0; b < blocks; b++) finalBytes.push(ecBlocks[b][i])
	}
	return finalBytes
}

function applyMaskRule(maskId, r, c) {
	switch (maskId) {
		case 0: return (r + c) % 2 === 0
		case 1: return r % 2 === 0
		case 2: return c % 3 === 0
		case 3: return (r + c) % 3 === 0
		case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
		case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
		case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
		case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
		default: return false
	}
}

function placeFormatBits(grid, size, maskId) {
	const bits = FORMAT_BITS_M[maskId]
	const bitAt = (i) => (bits >> i) & 1
	// Top-left around finder (bits 14..0)
	const tlCoords = [
		[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
		[7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
	]
	for (let i = 0; i < 15; i++) {
		const [r, c] = tlCoords[i]
		grid[r][c] = bitAt(14 - i)
	}
	// Bottom-left & top-right copy
	for (let i = 0; i < 7; i++) grid[size - 1 - i][8] = bitAt(14 - i)
	for (let i = 7; i < 15; i++) grid[8][size - 15 + i] = bitAt(14 - i)
}

function penaltyScore(grid, size) {
	let score = 0
	for (let r = 0; r < size; r++) {
		let run = 1
		for (let c = 1; c < size; c++) {
			if (grid[r][c] === grid[r][c - 1]) run++
			else { if (run >= 5) score += 3 + (run - 5); run = 1 }
		}
		if (run >= 5) score += 3 + (run - 5)
	}
	for (let c = 0; c < size; c++) {
		let run = 1
		for (let r = 1; r < size; r++) {
			if (grid[r][c] === grid[r - 1][c]) run++
			else { if (run >= 5) score += 3 + (run - 5); run = 1 }
		}
		if (run >= 5) score += 3 + (run - 5)
	}
	for (let r = 0; r < size - 1; r++) {
		for (let c = 0; c < size - 1; c++) {
			const v = grid[r][c]
			if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3
		}
	}
	return score
}

export function generateQrMatrix(text) {
	const bytes = encodeUtf8Bytes(String(text || ''))
	const spec = VERSION_M.find(([, , cap]) => bytes.length + 2 <= cap)
	if (!spec) throw new Error('二维码内容超出 Version 6 容量')
	const [ver, size, totalDataBytes, blocks, ecPerBlock, align] = spec
	const codewords = buildCodewords(bytes, totalDataBytes, blocks, ecPerBlock)

	const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1))
	const isFunc = Array.from({ length: size }, () => new Uint8Array(size))

	const setFunc = (r, c, val) => {
		if (r >= 0 && r < size && c >= 0 && c < size) {
			grid[r][c] = val ? 1 : 0
			isFunc[r][c] = 1
		}
	}

	const drawFinder = (top, left) => {
		for (let dr = -1; dr <= 7; dr++) {
			for (let dc = -1; dc <= 7; dc++) {
				const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
				const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
				const isCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
				setFunc(top + dr, left + dc, inOuter && (isBorder || isCore))
			}
		}
	}
	drawFinder(0, 0)
	drawFinder(0, size - 7)
	drawFinder(size - 7, 0)

	// Timing patterns
	for (let i = 8; i < size - 8; i++) {
		setFunc(6, i, i % 2 === 0)
		setFunc(i, 6, i % 2 === 0)
	}

	// Alignment patterns
	for (const r0 of align) {
		for (const c0 of align) {
			if (isFunc[r0][c0]) continue
			for (let dr = -2; dr <= 2; dr++) {
				for (let dc = -2; dc <= 2; dc++) {
					const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
					setFunc(r0 + dr, c0 + dc, dark)
				}
			}
		}
	}

	// Reserve format info & dark module
	for (let i = 0; i < 9; i++) {
		if (!isFunc[8][i]) setFunc(8, i, 0)
		if (!isFunc[i][8]) setFunc(i, 8, 0)
	}
	for (let i = 0; i < 8; i++) {
		setFunc(8, size - 1 - i, 0)
		setFunc(size - 1 - i, 8, 0)
	}
	setFunc(4 * ver + 9, 8, 1)

	// Zig-zag bit placement
	let bitIdx = 0
	const totalDataBits = codewords.length * 8
	for (let right = size - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5
		const upward = ((size - 1 - right) >> 1) % 2 === 0
		for (let i = 0; i < size; i++) {
			const r = upward ? size - 1 - i : i
			for (let dx = 0; dx < 2; dx++) {
				const c = right - dx
				if (isFunc[r][c]) continue
				let bit = 0
				if (bitIdx < totalDataBits) {
					bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1
					bitIdx++
				}
				grid[r][c] = bit
			}
		}
	}

	// Choose optimal mask 0..7
	let bestMask = 0
	let bestPenalty = Infinity
	let bestGrid = null
	for (let m = 0; m < 8; m++) {
		const cand = grid.map((row) => Int8Array.from(row))
		for (let r = 0; r < size; r++) {
			for (let c = 0; c < size; c++) {
				if (!isFunc[r][c] && applyMaskRule(m, r, c)) cand[r][c] ^= 1
			}
		}
		placeFormatBits(cand, size, m)
		const p = penaltyScore(cand, size)
		if (p < bestPenalty) {
			bestPenalty = p
			bestMask = m
			bestGrid = cand
		}
	}
	return { size, mask: bestMask, matrix: bestGrid }
}

export function generateQrSvgDataUri(text, { dark = '#171918', light = '#ffffff', quiet = 4 } = {}) {
	const { size, matrix } = generateQrMatrix(text)
	const full = size + quiet * 2
	let paths = ''
	for (let r = 0; r < size; r++) {
		for (let c = 0; c < size; c++) {
			if (matrix[r][c] === 1) {
				paths += `M${c + quiet},${r + quiet}h1v1h-1z`
			}
		}
	}
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges">` +
		`<rect width="${full}" height="${full}" fill="${light}"/>` +
		`<path d="${paths}" fill="${dark}"/>` +
		`</svg>`
	return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}
