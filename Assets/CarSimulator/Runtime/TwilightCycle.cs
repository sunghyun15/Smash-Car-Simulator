using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace CarSimulator
{
    public sealed class TwilightCycle : MonoBehaviour
    {
        public GameRules rules;
        public Light moon;
        public Camera view;
        public Volume volume;
        [Range(0, 1)] public float startPhase = .07f;
        [Min(0)] public float duskIntensity = 2.15f, nightIntensity = .82f;
        [Header("하늘과 조명")]
        public Material skybox;
        public Vector2 duskLightAngles = new Vector2(13, 326);
        public Vector2 nightLightAngles = new Vector2(27, 18);
        public Color duskHaze = new Color(.58f, .53f, .68f);
        public Color nightHaze = new Color(.19f, .29f, .47f);

        static readonly int NightBlend = Shader.PropertyToID("_NightBlend");
        static readonly int SunDirection = Shader.PropertyToID("_SunDirection");
        static readonly int MoonDirection = Shader.PropertyToID("_MoonDirection");
        Material liveSky, previousSky;
        Bloom bloom;

        void Start()
        {
            if (volume) volume.profile.TryGet(out bloom);
            if (skybox)
            {
                previousSky = RenderSettings.skybox;
                liveSky = new Material(skybox) { name = skybox.name + " (Play)" };
                RenderSettings.skybox = liveSky;
                view.clearFlags = CameraClearFlags.Skybox;
            }
            LateUpdate();
        }

        void OnDestroy()
        {
            if (!liveSky) return;
            if (Application.isPlaying && RenderSettings.skybox == liveSky) RenderSettings.skybox = previousSky;
            Destroy(liveSky);
        }

        void LateUpdate()
        {
            float phase = (Time.time / Mathf.Max(30, rules.twilightCycleSeconds) + startPhase) * Mathf.PI * 2;
            ApplyLighting(.5f - .5f * Mathf.Cos(phase));
        }

        void ApplyLighting(float night)
        {
            Color haze = Color.Lerp(duskHaze, nightHaze, night);
            view.backgroundColor = liveSky ? haze : Color.Lerp(rules.duskSky, rules.nightSky, night);
            RenderSettings.fogColor = haze;
            RenderSettings.fogDensity = rules.fogDensity * Mathf.Lerp(1, .68f, night);
            RenderSettings.ambientSkyColor = Color.Lerp(new Color(.66f, .74f, .90f), new Color(.35f, .46f, .69f), night);
            RenderSettings.ambientEquatorColor = Color.Lerp(new Color(.49f, .45f, .53f), new Color(.25f, .33f, .51f), night);
            RenderSettings.ambientGroundColor = Color.Lerp(new Color(.38f, .30f, .33f), new Color(.18f, .23f, .36f), night);
            var sunset = Quaternion.Euler(duskLightAngles.x, duskLightAngles.y, 0);
            var moonrise = Quaternion.Euler(nightLightAngles.x, nightLightAngles.y, 0);
            moon.transform.rotation = Quaternion.Slerp(sunset, moonrise, Mathf.SmoothStep(0, 1, night));
            moon.color = Color.Lerp(rules.duskSun, rules.nightSun, night);
            moon.intensity = Mathf.Lerp(duskIntensity, nightIntensity, night);
            if (bloom != null) bloom.intensity.value = rules.bloomIntensity * Mathf.Lerp(1, 1.16f, night);

            if (!liveSky) return;
            liveSky.SetFloat(NightBlend, night);
            liveSky.SetVector(SunDirection, sunset * Vector3.back);
            liveSky.SetVector(MoonDirection, moonrise * Vector3.back);
        }
    }
}
