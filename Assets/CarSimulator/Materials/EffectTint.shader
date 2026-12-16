Shader "Car Simulator/Effect Tint"
{
    Properties
    {
        _BaseColor ("Color", Color) = (1,1,1,1)
        _FadeMode ("Fade mode", Float) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent" "RenderType"="Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha
        Cull Off
        ZWrite Off
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
            half4 _BaseColor;
            float _FadeMode;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; half4 color : COLOR; };
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; half4 color : COLOR; half fog : TEXCOORD1; };

            Varyings Vert(Attributes input)
            {
                Varyings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.uv = _FadeMode > 1.5 ? input.positionOS.xy + 0.5 : input.uv;
                output.color = _FadeMode > 1.5 ? half4(1,1,1,1) : input.color;
                output.fog = ComputeFogFactor(output.positionCS.z);
                return output;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                half4 tint = _BaseColor * input.color;
                if (_FadeMode > 1.5)
                    tint.a *= pow(saturate(1 - input.uv.y), 0.55);
                else if (_FadeMode > 0.5)
                    tint.a *= 1 - smoothstep(0.21, 0.5, length(input.uv - 0.5));
                return half4(MixFog(tint.rgb, input.fog), tint.a);
            }
            ENDHLSL
        }
    }
}
