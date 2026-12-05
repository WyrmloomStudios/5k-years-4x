Shader "Custom/UIFadeLeft"
{
    Properties
    {
        _MainTex ("Texture", 2D) = "white" {}
        _FadeStart ("Fade Start", Range(0, 1)) = 0.6
        _Color ("Color", Color) = (0, 0, 0, 1)
        _OpacityStart ("Opacity Start", Range(0, 1)) = 1
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off

        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            sampler2D _MainTex;
            float _FadeStart;
            fixed4 _Color;
            float _OpacityStart;

            struct appdata {
                float4 vertex : POSITION;
                float2 uv : TEXCOORD0;
            };

            struct v2f {
                float4 pos : SV_POSITION;
                float2 uv : TEXCOORD0;
            };

            v2f vert(appdata v) {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.uv = v.uv;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                fixed4 col = tex2D(_MainTex, i.uv);
                col.rgb = _Color.rgb;

                float alpha = _OpacityStart - saturate(((1 - i.uv.x) - _FadeStart) / (_OpacityStart - _FadeStart));
                col.a *= alpha;

                return col;
            }
            ENDCG
        }
    }
}
