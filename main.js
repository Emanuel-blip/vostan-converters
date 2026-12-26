/// Give canvas parametrs
const C = document.getElementById("myCanvas").getContext('2d');
const W = C.canvas.width;
const H = C.canvas.height;
const D = C.createImageData(W, H);

const cx = W/2;
const cy = H/2;
const buffer32 = new Uint32Array(D.data.buffer);

function AGBR(a, g, b, r) {
  return (a << 24) | (g << 16) | (b << 8) | r;
}

/*
 * @brief Checks if a given point (x, y) lies on the coordinate axes. This
 * function determines whether a pixel should be colored as part of the
 * coordinate system's axes based on a defined thickness (threshold).
 *
 * @param x The x-coordinate of the pixel.
 * @param y The y-coordinate of the pixel.
 * @return True if the point is within the axis threshold, false otherwise.
 *
 * @details In a standard HTML5 Canvas, the origin (0,0) is located at the
 * top-left corner. To render a centered Cartesian plane, we translate the axes
 * to the middle of the canvas dimensions (W/2, H/2).
 *
 * For the vertical axis (where x = cx), we calculate the distance |x - cx|. By
 * applying an inequality:
 *
 *           |x - cx| ⩽ 2  <=>  -2 ⩽ x - cx ⩽ 2 <=> x ∈ [-2, 2]
 *
 * I create a stroke with a total thickness of 4 units (pixels), centered 
 * perfectly on the calculated median. This mathematical approach ensures the 
 * axes remain visible and "thick" enough for display.
 */
function coordinatePlane(x, y) {
  const isAxis = Math.abs(x - cx) < 2;
  const isOrdinate = Math.abs(y - cy) < 2;

  if (isAxis || isOrdinate) {
    return AGBR(255, 0, 0, 0); /// Balck
  } else if (x % 50 < 1 | y % 50 < 1) {
        return AGBR(176, 184, 206, 0);
  } else if (x % 10 < 0.1 | y % 10 < 0.1) {
        return AGBR(234, 235, 254, 0);
  }
  return AGBR(0, 0, 0, 0); /// White
}

function blendChannel(s, d, sa, invA) {
  /// Blend formula:
  ///   source contributes with alpha (sa)
  ///   destination contributes with inverse alpha (inv)
  ///    >> 8 = divide by 256 (normalize back to 0–255 range)
  return (s * sa + d * invA) >> 8;
}

function unpack(c) {
  /// Extract BGR channels from source and destination.
  /// Each channel is 8 bits, so I isolate them using bit shift + mask.
  return {
    a: c >>> 24,         /// alpha
    g: (c >> 8) & 255,   /// green
    b: (c >> 16) & 255,  /// blue
    r: c & 255,          /// red
  };
}

function blend(s, d) {
  const sa = s >>> 24;
  if (0 == sa) {
    return d;
  }
  const S = unpack(s);
  const D = unpack(d);
  /// Alpha of source (how visible the source is)
  const inv = 255 - sa;
  const b = blendChannel(S.b, D.b, sa, inv);
  const g = blendChannel(S.g, D.g, sa, inv);
  const r = blendChannel(S.r, D.r, sa, inv);
  /// Pack result back into 32-bit color:
  /// [A][B][G][R]
  return (sa << 24) | (b << 16) | (g << 8) | r;
}

function getPixel(x, y) {
  let backgroundColor = AGBR(255, 255, 255, 255);
  backgroundColor = blend(coordinatePlane(x, y), backgroundColor);
  return backgroundColor;
}


function drawFrame32(buffer32) {
  for (let y = 0, i = 0; y < H; ++y) {
    for (let x = 0; x < W; ++x) {
      buffer32[i++] = getPixel(x, y);
    }
  }
}


/// Draw on frame
drawFrame32(buffer32);
C.putImageData(D, 0, 0);
