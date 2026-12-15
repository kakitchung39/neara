// DXGI FP16 desktop textures are linear scRGB with sRGB primaries.
// Lossless SDR normalization: scale SDR white to 1.0 and saturate without
// rolling off [0, 1] SDR content, so SDR white stays 255 and saturated colors never wash out.
Texture2D<float4> desktop : register(t0);
cbuffer Display : register(b0) { float inverseSdrWhite; };

float4 vertex(uint id : SV_VertexID) : SV_Position {
    // One clockwise triangle covers the viewport, with no vertex buffer.
    float2 uv = float2((id << 1) & 2, id & 2);
    return float4(uv * float2(2, -2) + float2(-1, 1), 0, 1);
}

float4 pixel(float4 position : SV_Position) : SV_Target {
    float3 rgb = saturate(desktop.Load(int3(position.xy, 0)).rgb * inverseSdrWhite);
    float3 srgb = lerp(12.92 * rgb, 1.055 * pow(rgb, 1.0 / 2.4) - 0.055, step(0.0031308, rgb));
    return float4(srgb, 1);
}
