Shader "Car Simulator/Twilight Sky"
{
    Properties
    {
        _DuskHorizon ("Dusk horizon", Color) = (0.70, 0.56, 0.70, 1)
        _DuskZenith ("Dusk zenith", Color) = (0.19, 0.42, 0.73, 1)
        _NightHorizon ("Night horizon", Color) = (0.23, 0.37, 0.57, 1)
        _NightZenith ("Night zenith", Color) = (0.055, 0.11, 0.25, 1)
        _SunsetColor ("Sunset glow", Color) = (1, 0.55, 0.35, 1)
        _CloudCover ("Cloud cover", Range(0, 1)) = 0.47
        _CloudSpeed ("Cloud drift", Range(0, 0.04)) = 0.007
        _NightBlend ("Night", Range(0, 1)) = 0
        _SunDirection ("Sun direction", Vector) = (0.53, 0.18, -0.83, 0)
        _MoonDirection ("Moon direction", Vector) = (0.43, 0.36, -0.83, 0)
    }

    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
        Cull Off
        ZWrite Off
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.0
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
            float4 _DuskHorizon, _DuskZenith, _NightHorizon, _NightZenith, _SunsetColor;
            float4 _SunDirection, _MoonDirection;
            float _CloudCover, _CloudSpeed, _NightBlend;
            CBUFFER_END

            struct Attributes { float3 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 direction : TEXCOORD0; };

            Varyings Vert(Attributes input)
            {
                Varyings output;
                output.positionCS = TransformObjectToHClip(input.positionOS);
                output.direction = TransformObjectToWorldDir(input.positionOS, false);
                return output;
            }

            float Hash(float2 samplePos)
            {
                float3 p = frac(float3(samplePos.xyx) * 0.1031);
                p += dot(p, p.yzx + 33.33);
                return frac((p.x + p.y) * p.z);
            }

            float Noise(float2 samplePos)
            {
                float2 cell = floor(samplePos);
                float2 f = frac(samplePos);
                f = f * f * (3.0 - 2.0 * f);
                return lerp(lerp(Hash(cell), Hash(cell + float2(1, 0)), f.x),
                            lerp(Hash(cell + float2(0, 1)), Hash(cell + 1), f.x), f.y);
            }

            float CloudShape(float2 samplePos)
            {
                float broad = Noise(samplePos);
                float edges = Noise(samplePos * 2.11 + float2(7, 14));
                float detail = Noise(samplePos * 5.26 - float2(5, 8));
                return broad * 0.61 + edges * 0.27 + detail * 0.12;
            }

            float Stars(float3 ray)
            {
                float2 samplePos = ray.xz * (196.0 / (1.0 + ray.y));
                float2 cell = floor(samplePos);
                float choice = Hash(cell);
                float2 center = float2(Hash(cell + 17.4), Hash(cell - 8.9)) * 0.58 + 0.21;
                float distanceToCenter = length(frac(samplePos) - center);
                float star = 1.0 - smoothstep(0.03, max(0.09, fwidth(samplePos.x) + fwidth(samplePos.y)), distanceToCenter);
                return star * smoothstep(0.992, 1.0, choice) * smoothstep(0.08, 0.4, ray.y);
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float3 ray = normalize(input.direction);
                float altitude = max(ray.y, 0.0);
                float night = _NightBlend;
                float daylight = 1.0 - night;
                float sunDot = dot(ray, normalize(_SunDirection.xyz));
                float moonDot = dot(ray, normalize(_MoonDirection.xyz));
                float sunset = pow(saturate(sunDot * 0.52 + 0.48), 4.3) * exp2(-altitude * 3.5);
                float heightBlend = pow(saturate(altitude * 1.85), 0.67);
                float3 dusk = lerp(_DuskHorizon.rgb, _DuskZenith.rgb, heightBlend);
                dusk = lerp(dusk, _SunsetColor.rgb, sunset * (0.36 + 0.48 * daylight));
                float3 midnight = lerp(_NightHorizon.rgb, _NightZenith.rgb, pow(saturate(altitude * 2.1), 0.72));
                float3 color = lerp(dusk, midnight, night);

                float nightBodies = smoothstep(0.53, 0.93, night);
                float horizon = smoothstep(-0.018, 0.025, ray.y);
                float sunRadius = 1.0 - sunDot;
                float sunGlow = exp2(-sunRadius * 55.0) * daylight * daylight * horizon;
                float sunDisc = (1.0 - smoothstep(0.00007, 0.00016, sunRadius)) * smoothstep(0.35, 0.82, daylight);
                color += _SunsetColor.rgb * sunGlow * 0.46 + float3(2.5, 1.65, 0.88) * sunDisc * horizon;

                float moonRadius = 1.0 - moonDot;
                float moonDisc = 1.0 - smoothstep(0.000055, 0.000115, moonRadius);
                float moonGlow = exp2(-moonRadius * 165.0) * 0.11;
                float moonMottle = lerp(0.72, 1.0, Noise(ray.xz * 280.0));
                color += float3(0.55, 0.73, 1.0) * nightBodies * (moonGlow + moonDisc * moonMottle * 1.55);
                if (night > 0.53)
                    color += Stars(ray) * nightBodies * float3(0.60, 0.72, 0.91);

                float cloudHeight = smoothstep(0.022, 0.11, ray.y);
                float2 cloudPlane = ray.xz / (altitude + 0.24);
                float drift = _Time.y * _CloudSpeed;
                float2 driftOffset = float2(drift, drift * 0.26);
                float2 cloudUV = cloudPlane * float2(1.75, 3.05) + driftOffset + float2(20, 6);
                float density = CloudShape(cloudUV);
                float cutoff = lerp(0.72, 0.35, _CloudCover);
                float cloud = smoothstep(cutoff - 0.035, cutoff + 0.115, density);
                float edgeLight = saturate((density - CloudShape(cloudUV + float2(0.15, -0.12))) * 4.8 + 0.35);
                float lightAmount = saturate(0.18 + edgeLight * 0.39 + sunset * 0.62);
                float3 cloudDusk = lerp(float3(0.17, 0.16, 0.26), float3(0.86, 0.49, 0.40), lightAmount);
                float3 cloudNight = lerp(float3(0.018, 0.030, 0.073), float3(0.067, 0.107, 0.183), edgeLight);
                color = lerp(color, lerp(cloudDusk, cloudNight, night), cloud * cloudHeight * 0.83);

                float wisps = smoothstep(0.61, 0.81, Noise(cloudPlane * float2(3.6, 10.5) - driftOffset * 0.46 + 47.0));
                float3 wispTint = lerp(float3(0.56, 0.40, 0.53), float3(0.058, 0.092, 0.16), night);
                color = lerp(color, wispTint, wisps * cloudHeight * (1.0 - cloud) * 0.30);

                return half4(color, 1);
            }
            ENDHLSL
        }
    }
    Fallback Off
}
