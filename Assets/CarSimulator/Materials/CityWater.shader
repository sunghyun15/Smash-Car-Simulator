Shader "Car Simulator/City Water"
{
    Properties
    {
        _BaseColor ("Water tint", Color) = (0.26, 0.56, 0.63, 0.75)
        _Foam ("Foam tint", Color) = (0.69, 0.89, 0.88, 1)
        _WaveStrength ("Wave strength", Range(0, 1)) = 0.42
        _WaveSpeed ("Wave speed", Range(0, 2)) = 0.63
        _ShoreLine ("Ocean shoreline Z", Float) = 88.2
        _FarShoreLine ("Far shoreline Z", Float) = 184.8
        _ShoreFoam ("Shore foam", Range(0, 1)) = 1
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent" "RenderType"="Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
            half4 _BaseColor, _Foam;
            float _WaveStrength, _WaveSpeed, _ShoreLine, _FarShoreLine, _ShoreFoam;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; half fog : TEXCOORD1; };

            Varyings Vert(Attributes input)
            {
                Varyings output;
                float3 p = TransformObjectToWorld(input.positionOS.xyz);
                float t = _Time.y * _WaveSpeed;
                p.y += (sin(p.x * 0.37 + p.z * 0.63 + t) + sin(p.z * 0.82 - t * 1.75)) * 0.055 * _WaveStrength;
                output.positionCS = TransformWorldToHClip(p);
                output.positionWS = p;
                output.fog = ComputeFogFactor(output.positionCS.z);
                return output;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float2 p = input.positionWS.xz;
                float t = _Time.y * _WaveSpeed;
                half ripple = sin(p.x * 1.62 + p.y * 1.45 - t * 2.2) * sin(p.x * 0.36 - p.y * 1.97 + t * 1.3);
                half spectrum = 0.89 + 0.18 * ripple * _WaveStrength;
                float beach = min(abs(p.y - _ShoreLine), abs(p.y - _FarShoreLine));
                half wash = saturate(1.0 - beach / 6.0);
                half foam = smoothstep(0.51, 0.93, sin(beach * 2.7 + sin(p.x * 0.7 + t) * 0.62 - t * 2.0)) * wash * _ShoreFoam;
                half3 color = lerp(_BaseColor.rgb * spectrum, _Foam.rgb, foam * 0.72);
                return half4(MixFog(color, input.fog), lerp(_BaseColor.a, 0.92, foam));
            }
            ENDHLSL
        }
    }
}
