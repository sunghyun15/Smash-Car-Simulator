using UnityEngine;
using UnityEngine.UI;

namespace CarSimulator
{
    [RequireComponent(typeof(CanvasRenderer))]
    public sealed class CityMinimap : MaskableGraphic
    {
        public SourceMapData map;
        public RectTransform playerMarker;
        bool racing;

        public void SetPlayer(Vector3 p, float yaw, bool showRace)
        {
            if (!isActiveAndEnabled || !map) return;
            var point = ToCanvas(p.x, p.z);
            var rect = rectTransform.rect;
            playerMarker.anchoredPosition = new Vector2(Mathf.Clamp(point.x, rect.xMin, rect.xMax), Mathf.Clamp(point.y, rect.yMin, rect.yMax));
            playerMarker.localRotation = Quaternion.Euler(0, 0, 180 - yaw);
            if (showRace != racing) { racing = showRace; SetVerticesDirty(); }
        }

        protected override void OnPopulateMesh(VertexHelper mesh)
        {
            mesh.Clear();
            var rect = rectTransform.rect;
            Quad(mesh, rect.min, new Vector2(rect.xMin, rect.yMax), rect.max, new Vector2(rect.xMax, rect.yMin), color);
            if (!map) return;
            foreach (var area in map.landmarks)
            {
                var a = ToCanvas(area.x - area.w / 2, area.z - area.d / 2);
                var b = ToCanvas(area.x + area.w / 2, area.z + area.d / 2);
                var tint = area.kind == "water" ? new Color(.24f, .46f, .56f, .9f) : area.kind == "park" ? new Color(.35f, .51f, .38f, .9f) : new Color(.48f, .55f, .53f, .82f);
                Quad(mesh, a, new Vector2(a.x, b.y), b, new Vector2(b.x, a.y), tint);
            }
            foreach (var road in map.roads)
                Path(mesh, road.points, Mathf.Max(1.1f, road.width * rect.width / map.worldBounds.width), new Color(.87f, .88f, .80f));
            if (racing) Path(mesh, map.raceRoute, 2.5f, new Color(.95f, .68f, .17f));
        }

        Vector2 ToCanvas(float x, float z)
        {
            var rect = rectTransform.rect;
            // The source city faces north along negative Z. Import reflects X.
            return new Vector2(Mathf.LerpUnclamped(rect.xMax, rect.xMin, (x - map.worldBounds.xMin) / map.worldBounds.width),
                Mathf.LerpUnclamped(rect.yMax, rect.yMin, (z - map.worldBounds.yMin) / map.worldBounds.height));
        }

        void Path(VertexHelper mesh, SourcePoint[] path, float width, Color tint)
        {
            for (int i = 1; i < path.Length; i++)
            {
                var a = ToCanvas(path[i - 1].x, path[i - 1].z);
                var b = ToCanvas(path[i].x, path[i].z);
                var edge = Vector2.Perpendicular((b - a).normalized) * (width / 2);
                Quad(mesh, a - edge, a + edge, b + edge, b - edge, tint);
            }
        }

        static void Quad(VertexHelper mesh, Vector2 a, Vector2 b, Vector2 c, Vector2 d, Color tint)
        {
            var start = mesh.currentVertCount;
            mesh.AddVert(a, tint, Vector2.zero); mesh.AddVert(b, tint, Vector2.zero);
            mesh.AddVert(c, tint, Vector2.zero); mesh.AddVert(d, tint, Vector2.zero);
            mesh.AddTriangle(start, start + 1, start + 2);
            mesh.AddTriangle(start, start + 2, start + 3);
        }
    }
}
