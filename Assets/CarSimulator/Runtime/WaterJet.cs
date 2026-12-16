using UnityEngine;

namespace CarSimulator
{
    public sealed class WaterJet : MonoBehaviour
    {
        public static WaterJet Instance { get; private set; }
        public Material dropletMaterial;

        void Awake() => Instance = this;

        public static void Emit(Vector3 origin, float duration)
        {
            if (Instance) Instance.Create(origin, duration);
        }

        public ParticleSystem Create(Vector3 origin, float duration)
        {
            var emitter = new GameObject("Water droplets");
            emitter.transform.position = origin + Vector3.up * .55f;
            emitter.transform.rotation = Quaternion.Euler(-90, 0, 0);
            var particles = emitter.AddComponent<ParticleSystem>();
            particles.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = particles.main;
            main.startSpeed = new ParticleSystem.MinMaxCurve(4, 6.7f);
            main.startSize = new ParticleSystem.MinMaxCurve(.035f, .09f);
            main.startLifetime = new ParticleSystem.MinMaxCurve(.65f, 1.2f);
            main.gravityModifier = 1.2f;
            main.duration = duration > 0 ? duration : 3;
            main.loop = duration <= 0;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.startColor = new Color(.68f, .88f, 1f, .81f);
            var emission = particles.emission;
            emission.rateOverTime = 75;
            var shape = particles.shape;
            shape.shapeType = ParticleSystemShapeType.Cone;
            shape.radius = .085f;
            shape.angle = 19;
            var renderer = emitter.GetComponent<ParticleSystemRenderer>();
            renderer.sharedMaterial = dropletMaterial;
            renderer.renderMode = ParticleSystemRenderMode.Stretch;
            renderer.lengthScale = 2;
            particles.Play();
            if (duration > 0) Destroy(emitter, duration + 1.4f);
            return particles;
        }
    }
}
