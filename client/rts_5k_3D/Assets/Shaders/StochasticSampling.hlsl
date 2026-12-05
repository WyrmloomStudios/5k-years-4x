#ifndef STOCHASTIC_SAMPLING_INCLUDED
#define STOCHASTIC_SAMPLING_INCLUDED

float2 StochasticHash(float2 p)
{
    p = float2(dot(p, float2(127.1, 311.7)),
               dot(p, float2(269.5, 183.3)));
    return frac(sin(p) * 43758.5453);
}

void StochasticSample_float(UnityTexture2D Tex, UnitySamplerState SS, float2 UV, out float4 Out)
{

    float2 dx = ddx(UV);
    float2 dy = ddy(UV);

    const float2x2 toSkewed = float2x2(1.0, 0.0, -0.57735027, 1.15470054);
    float2 skewed = mul(toSkewed, UV * 3.4641016);

    float2 baseId = floor(skewed);
    float2 f      = frac(skewed);

    bool   lower = (f.x + f.y < 1.0);
    float3 bary  = lower
        ? float3(1.0 - f.x - f.y, f.y, f.x)
        : float3(f.x + f.y - 1.0, 1.0 - f.x, 1.0 - f.y);

    float2 id0 = baseId + (lower ? float2(0.0, 0.0) : float2(1.0, 1.0));
    float2 id1 = baseId + float2(0.0, 1.0);
    float2 id2 = baseId + float2(1.0, 0.0);

    float2 o0 = StochasticHash(id0);
    float2 o1 = StochasticHash(id1);
    float2 o2 = StochasticHash(id2);

    float4 c0 = SAMPLE_TEXTURE2D_GRAD(Tex.tex, SS.samplerstate, UV + o0, dx, dy);
    float4 c1 = SAMPLE_TEXTURE2D_GRAD(Tex.tex, SS.samplerstate, UV + o1, dx, dy);
    float4 c2 = SAMPLE_TEXTURE2D_GRAD(Tex.tex, SS.samplerstate, UV + o2, dx, dy);

    float3 w = bary * bary * bary;
    w /= dot(w, float3(1.0, 1.0, 1.0));

    Out = c0 * w.x + c1 * w.y + c2 * w.z;
}

#endif
