using UnityEngine;

namespace CarSimulator
{
    [RequireComponent(typeof(AudioSource))]
    public sealed class EngineAudio : MonoBehaviour
    {
        public PlayerCar player;
        [Range(0, 1)] public float engineVolume = .23f;
        AudioSource source;
        AudioClip engine;
        static AudioClip impact, cue;

        void Start()
        {
            engine = Wave("Electric motor", 1f, 105, false, true);
            source = GetComponent<AudioSource>();
            source.clip = engine;
            source.loop = true;
            source.Play();
        }

        void Update()
        {
            var speed = player.SpeedKmh;
            source.pitch = Mathf.Lerp(.52f, 1.85f, Mathf.Clamp01(speed / 130)) + (player.Boosting ? .32f : 0);
            var target = player.ControlsLocked || Time.timeScale == 0 ? 0 : engineVolume * Mathf.Lerp(.14f, 1, Mathf.Clamp01(speed / 80));
            source.volume = Mathf.MoveTowards(source.volume, target, 1.5f * Time.unscaledDeltaTime);
        }

        void OnDestroy() { if (engine) Destroy(engine); }

        public static void PlayImpact(Vector3 position, float speed)
        {
            if (!impact) impact = Wave("Impact", .22f, 66, true, false);
            AudioSource.PlayClipAtPoint(impact, position, Mathf.Clamp(speed * .034f, .09f, .7f));
        }

        public static void PlayCue(Vector3 position, float frequency, float length)
        {
            if (!cue) cue = Wave("Checkpoint", .18f, 820, false, false);
            var emitter = new GameObject("Checkpoint sound");
            emitter.transform.position = position;
            var audio = emitter.AddComponent<AudioSource>();
            audio.clip = cue;
            audio.pitch = frequency / 820;
            audio.volume = .33f;
            audio.Play();
            Destroy(emitter, Mathf.Max(.3f, length + .1f));
        }

        static AudioClip Wave(string label, float seconds, float frequency, bool noisy, bool loop)
        {
            const int sampleRate = 24000;
            var frames = new float[Mathf.CeilToInt(seconds * sampleRate)];
            var noise = new System.Random(942);
            for (int i = 0; i < frames.Length; i++)
            {
                var progress = (float)i / frames.Length;
                var angle = i * frequency * (2 * Mathf.PI / sampleRate);
                var envelope = loop ? 1 : Mathf.Clamp01(progress * 100) * Mathf.Pow(1 - progress, 3);
                var roughness = noisy ? ((float)noise.NextDouble() - .5f) * .78f : 0;
                frames[i] = envelope * (.51f * Mathf.Sin(angle) + .15f * Mathf.Sin(angle * 2) + roughness);
            }
            var clip = AudioClip.Create(label, frames.Length, 1, sampleRate, false);
            clip.SetData(frames, 0);
            return clip;
        }
    }
}
