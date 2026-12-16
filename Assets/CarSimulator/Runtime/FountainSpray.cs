using System.Collections;
using UnityEngine;

namespace CarSimulator
{
    public sealed class FountainSpray : MonoBehaviour
    {
        public Vector3 spoutOffset;

        IEnumerator Start()
        {
            yield return null;
            if (!WaterJet.Instance) yield break;
            var spray = WaterJet.Instance.Create(transform.TransformPoint(spoutOffset), 0);
            spray.transform.SetParent(transform, true);
            var main = spray.main;
            main.startSpeed = new ParticleSystem.MinMaxCurve(3.1f, 4.8f);
            main.startLifetime = new ParticleSystem.MinMaxCurve(.65f, 1.0f);
            var shape = spray.shape;
            shape.angle = 28;
        }
    }
}
