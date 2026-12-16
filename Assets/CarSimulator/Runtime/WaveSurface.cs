using UnityEngine;

namespace CarSimulator
{
    [RequireComponent(typeof(Renderer))]
    public sealed class WaveSurface : MonoBehaviour
    {
        [Range(0, 1)] public float waveStrength = .42f;
        [Range(0, 2)] public float waveSpeed = .63f;
        Renderer water;
        MaterialPropertyBlock parameters;
        static readonly int WaveStrength = Shader.PropertyToID("_WaveStrength");
        static readonly int WaveSpeed = Shader.PropertyToID("_WaveSpeed");

        void OnEnable()
        {
            water = GetComponent<Renderer>();
            parameters = new MaterialPropertyBlock();
            Apply();
        }

        void OnValidate()
        {
            if (water && parameters != null) Apply();
        }

        void Apply()
        {
            water.GetPropertyBlock(parameters);
            parameters.SetFloat(WaveStrength, waveStrength);
            parameters.SetFloat(WaveSpeed, waveSpeed);
            water.SetPropertyBlock(parameters);
        }
    }
}
