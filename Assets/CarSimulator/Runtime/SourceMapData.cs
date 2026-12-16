using UnityEngine;

namespace CarSimulator
{
    [CreateAssetMenu(menuName = "Car Simulator/Minimap")]
    public sealed class SourceMapData : ScriptableObject
    {
        public Rect worldBounds = Rect.MinMaxRect(-448, -245, 448, 377);
        public SourceRoad[] roads;
        public SourceMapRect[] landmarks;
        public SourcePoint[] raceRoute;
    }
}
