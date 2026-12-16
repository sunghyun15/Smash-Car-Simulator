using System;
using UnityEngine;

namespace CarSimulator
{
    public sealed class TurnGuides : MonoBehaviour
    {
        [Serializable]
        public struct Guide
        {
            public int checkpoint;
            public GameObject barrier;
        }

        public GameController game;
        public Guide[] guides;
        int active = -2;

        void LateUpdate()
        {
            int next = game.RaceRunning ? game.Checkpoint : -1;
            if (active == next) return;
            foreach (var item in guides)
                if (item.barrier) item.barrier.SetActive(next == item.checkpoint);
            active = next;
        }
    }
}
