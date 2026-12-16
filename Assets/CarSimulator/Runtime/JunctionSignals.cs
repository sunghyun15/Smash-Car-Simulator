using System;
using System.Collections.Generic;
using UnityEngine;

namespace CarSimulator
{
    [DisallowMultipleComponent]
    public sealed class JunctionSignals : MonoBehaviour
    {
        [Serializable]
        public sealed class Approach
        {
            public Transform stopLine;
            [Range(0, 1)] public int axis;
            public float roadHalfWidth;
            public GameObject red, amber, green;
            public GameObject[] waitIcons, walkIcons;
            internal bool RedPhase;
            internal DestructibleProp Signal;
            public bool MustStop => RedPhase && (!Signal || !Signal.Broken);
        }

        public Approach[] approaches = Array.Empty<Approach>();
        [Min(2)] public float greenSeconds = 10;
        [Min(.5f)] public float amberSeconds = 2.1f;
        [Min(.25f)] public float clearanceSeconds = .85f;
        [Min(2)] public float walkSeconds = 6.5f;
        [Min(0)] public float walkFlashSeconds = 3;
        public float offsetSeconds;

        static readonly List<JunctionSignals> Active = new List<JunctionSignals>();
        int lastState = -1;

        void OnEnable()
        {
            foreach (var road in approaches)
                road.Signal = road.red ? road.red.GetComponentInParent<DestructibleProp>() : null;
            Active.Add(this);
            lastState = -1;
            Apply(Time.time);
        }

        void OnDisable() => Active.Remove(this);
        void Update() => Apply(Time.time);

        public void Apply(float seconds)
        {
            float roadDuration = greenSeconds + amberSeconds + clearanceSeconds;
            float cycle = 2 * roadDuration + walkSeconds + walkFlashSeconds + clearanceSeconds;
            float phase = Mathf.Repeat(seconds + offsetSeconds, cycle);
            int state = 4; // All cars red, pedestrians wait.
            if (phase < 2 * roadDuration)
            {
                int axis = phase < roadDuration ? 0 : 1;
                float driveTime = phase - axis * roadDuration;
                if (driveTime < greenSeconds) state = 2 * axis;
                else if (driveTime < greenSeconds + amberSeconds) state = 2 * axis + 1;
            }
            else
            {
                float walkTime = phase - 2 * roadDuration;
                if (walkTime < walkSeconds + walkFlashSeconds)
                    state = walkTime < walkSeconds || Mathf.Repeat(walkTime - walkSeconds, .56f) < .28f ? 5 : 6;
            }

            if (state == lastState) return;
            lastState = state;
            foreach (var road in approaches)
            {
                bool green = state == road.axis * 2;
                bool amber = state == road.axis * 2 + 1;
                road.RedPhase = !green && !amber;
                road.red.SetActive(road.RedPhase);
                road.amber.SetActive(amber);
                road.green.SetActive(green);
                foreach (var icon in road.waitIcons) icon.SetActive(state < 5);
                foreach (var icon in road.walkIcons) icon.SetActive(state == 5);
            }
        }

        public static float LimitTrafficStep(Vector3 position, Vector3 direction, float frontOffset, float travel, float dt)
        {
            foreach (var junction in Active)
            {
                if ((junction.transform.position - position).sqrMagnitude > 29 * 29) continue;
                foreach (var road in junction.approaches)
                {
                    if (!road.MustStop) continue;
                    var outward = road.stopLine.forward;
                    float closing = -Vector3.Dot(outward, direction);
                    if (closing < .65f) continue;
                    var offset = position - road.stopLine.position;
                    if (Mathf.Abs(offset.y) > 3.2f || Mathf.Abs(Vector3.Dot(offset, road.stopLine.right)) > road.roadHalfWidth) continue;
                    float gap = Vector3.Dot(offset, outward) - frontOffset * closing - .27f;
                    if (gap < -.35f || gap > 12f) continue;
                    float available = Mathf.Max(0, gap) / closing;
                    travel = Mathf.Min(travel, available, Mathf.Sqrt(2 * 8 * available) * dt);
                }
            }
            return travel;
        }
    }
}
