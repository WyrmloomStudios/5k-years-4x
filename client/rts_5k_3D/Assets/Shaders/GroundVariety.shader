Shader "World/GroundVariety"
{
    Properties
    {
        [Header(Textures)]
        _TexBase ("Ground Base", 2D) = "white" {}
        _Tex1 ("Ground Variant 1", 2D) = "white" {}
        _Tex2 ("Ground Variant 2", 2D) = "white" {}
        _Tex3 ("Ground Variant 3", 2D) = "white" {}
        _Tex4 ("Ground Variant 4", 2D) = "white" {}

        [Header(Layout)]
        _TileSize ("Tile Size (world units per texture repeat)", Float) = 6.0
        _PatchSize ("Patch Size (world units per variation patch)", Float) = 30.0
        _BlendSharpness ("Patch Blend Sharpness", Range(1, 8)) = 2.5

        [Header(Macro Variation)]
        _MacroSize ("Macro Patch Size (world units)", Float) = 110.0
        _MacroStrength ("Macro Shade Strength", Range(0, 0.5)) = 0.10

        _Tint ("Tint", Color) = (1, 1, 1, 1)
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float _TileSize;
            float _PatchSize;
            float _BlendSharpness;
            float _MacroSize;
            float _MacroStrength;
            half4 _Tint;
        CBUFFER_END
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag

            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_TexBase); SAMPLER(sampler_TexBase);
            TEXTURE2D(_Tex1);
            TEXTURE2D(_Tex2);
            TEXTURE2D(_Tex3);
            TEXTURE2D(_Tex4);

            struct Attributes
            {
                float3 positionOS : POSITION;
                float3 normalOS   : NORMAL;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                half   fogFactor  : TEXCOORD2;
            };

            float Hash21(float2 p)
            {
                p = frac(p * float2(123.34, 345.45));
                p += dot(p, p + 34.345);
                return frac(p.x * p.y);
            }

            float ValueNoise(float2 p)
            {
                float2 i = floor(p);
                float2 f = frac(p);
                f = f * f * (3.0 - 2.0 * f);
                float a = Hash21(i);
                float b = Hash21(i + float2(1, 0));
                float c = Hash21(i + float2(0, 1));
                float d = Hash21(i + float2(1, 1));
                return lerp(lerp(a, b, f.x), lerp(c, d, f.x), f.y);
            }

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float2 uv = i.positionWS.xz / max(_TileSize, 0.001);

                float2 pp = i.positionWS.xz / max(_PatchSize, 0.001);
                float n = 0.65 * ValueNoise(pp) + 0.35 * ValueNoise(pp * 3.1 + 41.7);

                n = smoothstep(0.22, 0.78, n);

                float s = clamp(n * 5.0 - 0.5, 0.0, 4.0);
                half4 w;
                half w0;
                w0  = pow(saturate(1.0 - abs(s - 0.0)), _BlendSharpness);
                w.x = pow(saturate(1.0 - abs(s - 1.0)), _BlendSharpness);
                w.y = pow(saturate(1.0 - abs(s - 2.0)), _BlendSharpness);
                w.z = pow(saturate(1.0 - abs(s - 3.0)), _BlendSharpness);
                w.w = pow(saturate(1.0 - abs(s - 4.0)), _BlendSharpness);
                half invSum = 1.0 / (w0 + w.x + w.y + w.z + w.w + 1e-4);

                half3 albedo =
                      SAMPLE_TEXTURE2D(_TexBase, sampler_TexBase, uv).rgb * w0
                    + SAMPLE_TEXTURE2D(_Tex1,    sampler_TexBase, uv).rgb * w.x
                    + SAMPLE_TEXTURE2D(_Tex2,    sampler_TexBase, uv).rgb * w.y
                    + SAMPLE_TEXTURE2D(_Tex3,    sampler_TexBase, uv).rgb * w.z
                    + SAMPLE_TEXTURE2D(_Tex4,    sampler_TexBase, uv).rgb * w.w;
                albedo *= invSum;

                float macro = ValueNoise(i.positionWS.xz / max(_MacroSize, 0.001)) * 2.0 - 1.0;
                albedo *= 1.0 + macro * _MacroStrength;
                albedo *= _Tint.rgb;

                float3 normalWS = normalize(i.normalWS);
                float4 shadowCoord = TransformWorldToShadowCoord(i.positionWS);
                Light mainLight = GetMainLight(shadowCoord);
                half3 lighting = mainLight.color * mainLight.shadowAttenuation
                               * saturate(dot(normalWS, mainLight.direction));
                half3 color = albedo * (lighting + SampleSH(normalWS));

                color = MixFog(color, i.fogFactor);
                return half4(color, 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ColorMask R
            ZWrite On

            HLSLPROGRAM
            #pragma vertex DepthVert
            #pragma fragment DepthFrag

            struct Attributes { float3 positionOS : POSITION; };
            struct Varyings  { float4 positionCS : SV_POSITION; };

            Varyings DepthVert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS);
                return o;
            }

            half DepthFrag(Varyings i) : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode" = "DepthNormals" }
            ZWrite On

            HLSLPROGRAM
            #pragma vertex DepthNormalsVert
            #pragma fragment DepthNormalsFrag

            struct Attributes
            {
                float3 positionOS : POSITION;
                float3 normalOS   : NORMAL;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 normalWS   : TEXCOORD0;
            };

            Varyings DepthNormalsVert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                return o;
            }

            half4 DepthNormalsFrag(Varyings i) : SV_Target
            {
                return half4(normalize(i.normalWS), 0);
            }
            ENDHLSL
        }
    }
}
