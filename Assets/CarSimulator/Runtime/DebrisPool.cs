using System.Collections.Generic;
using UnityEngine;

namespace CarSimulator
{
    public sealed class DebrisPool : MonoBehaviour
    {
        public int maximumPieces = 130;
        public float lifetime = 5;
        public static DebrisPool Instance { get; private set; }
        readonly Queue<GameObject> pieces = new Queue<GameObject>();
        readonly Collider[] blastTargets = new Collider[128];

        void Awake() => Instance = this;

        public static void Emit(Transform source, float mass, int maximumFragments, float speed, Vector3 direction)
        {
            if (Instance) Instance.EmitPieces(source, mass, maximumFragments, speed, direction);
        }

        void EmitPieces(Transform source, float mass, int maximumFragments, float speed, Vector3 direction)
        {
            if (maximumPieces <= 0 || maximumFragments <= 0) return;
            var nature = source.GetComponentInChildren<NatureFragments>();
            if (nature && nature.source && nature.pieces?.Length > 0 && nature.source.TryGetComponent<MeshRenderer>(out var natureRenderer))
            {
                var frame = nature.source.transform;
                int count = Mathf.Min(maximumFragments, nature.pieces.Length);
                var materials = natureRenderer.sharedMaterials;
                if (nature.cutMaterial)
                    materials = new[] { materials[0], nature.cutMaterial };
                var center = frame.TransformPoint(nature.source.sharedMesh.bounds.center);
                for (int i = 0; i < count; i++)
                {
                    var section = nature.pieces[i * nature.pieces.Length / count];
                    if (!section.mesh) continue;
                    var position = frame.TransformPoint(section.center);
                    var outward = Vector3.ProjectOnPlane(position - center, Vector3.up).normalized;
                    var kick = direction * Mathf.Min(speed * .35f, 13) + outward * Random.Range(1.8f, 3.3f);
                    SpawnPiece(section.mesh, materials, position, frame.rotation, frame.lossyScale, mass / (count * 2f), kick, .71f);
                }
                return;
            }

            var filters = source.GetComponentsInChildren<MeshFilter>();
            var maximum = Mathf.Min(maximumFragments, filters.Length);
            for (int i = 0; i < maximum; i++)
            {
                var filter = filters[i * filters.Length / maximum];
                var renderer = filter.GetComponent<MeshRenderer>();
                if (!renderer || !filter.sharedMesh) continue;
                SpawnPiece(filter.sharedMesh, renderer.sharedMaterials, filter.transform.position, filter.transform.rotation,
                    filter.transform.lossyScale, mass / (maximum * 2f), direction * Mathf.Min(speed * .43f, 16), 1);
            }
        }

        void SpawnPiece(Mesh mesh, Material[] materials, Vector3 position, Quaternion orientation, Vector3 scale, float mass, Vector3 kick, float colliderScale)
        {
            while (pieces.Count > 0 && (!pieces.Peek() || pieces.Count >= maximumPieces))
            {
                var oldest = pieces.Dequeue();
                if (oldest) Destroy(oldest);
            }
            var piece = new GameObject("Debris · " + mesh.name, typeof(MeshFilter), typeof(MeshRenderer), typeof(BoxCollider), typeof(Rigidbody));
            piece.layer = 10;
            piece.transform.SetParent(transform, false);
            piece.transform.SetPositionAndRotation(position, orientation);
            piece.transform.localScale = scale;
            piece.GetComponent<MeshFilter>().sharedMesh = mesh;
            piece.GetComponent<MeshRenderer>().sharedMaterials = materials;
            var bounds = mesh.bounds;
            var collider = piece.GetComponent<BoxCollider>();
            collider.center = bounds.center;
            collider.size = Vector3.Max(bounds.size * colliderScale, Vector3.one * .025f);
            var rb = piece.GetComponent<Rigidbody>();
            rb.mass = Mathf.Clamp(mass, .15f, 120);
            rb.linearVelocity = kick + Vector3.up * Random.Range(1.5f, 5.5f) + Random.insideUnitSphere * 2;
            rb.angularVelocity = Random.insideUnitSphere * 3;
            pieces.Enqueue(piece);
            Destroy(piece, lifetime);
        }

        public static void Explode(Vector3 origin, float radius, float strength)
        {
            if (!Instance) return;
            var flash = new GameObject("Explosion flash", typeof(Light), typeof(ExplosionFlash));
            flash.transform.SetPositionAndRotation(origin + Vector3.up * .8f, Quaternion.identity);
            var light = flash.GetComponent<Light>();
            light.type = LightType.Point;
            light.color = new Color(1, .46f, .133f);
            light.range = radius * 1.75f;
            light.intensity = 11;
            Instance.PushNearby(origin, radius, strength);
        }

        void PushNearby(Vector3 origin, float radius, float strength)
        {
            var affected = new HashSet<Rigidbody>();
            const int dynamicLayers = (1 << 8) | (1 << 9) | (1 << 10);
            var game = GameController.Instance;
            if (game && game.player && game.player.body && affected.Add(game.player.body))
                game.player.ApplyExplosion(origin, radius, strength);
            int count = Physics.OverlapSphereNonAlloc(origin, radius, blastTargets, dynamicLayers, QueryTriggerInteraction.Ignore);
            for (int i = 0; i < count; i++)
            {
                var rb = blastTargets[i].attachedRigidbody;
                if (rb && affected.Add(rb)) PushBody(rb, origin, radius, strength);
            }
        }

        static void PushBody(Rigidbody body, Vector3 origin, float radius, float strength)
        {
            if (body.isKinematic || radius <= 0 || strength <= 0) return;
            var delta = body.worldCenterOfMass - origin;
            var power = strength * (1 - Mathf.Clamp01(delta.magnitude / radius));
            if (power > 0) body.AddForce((delta.normalized * .7f + Vector3.up) * power, ForceMode.VelocityChange);
        }
    }
}

