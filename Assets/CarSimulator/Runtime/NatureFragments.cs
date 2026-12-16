using System;
using UnityEngine;

namespace CarSimulator
{
    [DisallowMultipleComponent]
    public sealed class NatureFragments : MonoBehaviour
    {
        [Serializable]
        public struct Piece
        {
            public Mesh mesh;
            public Vector3 center;
        }

        [Tooltip("조각을 만든 원본 메시와 재질을 참조합니다.")]
        public MeshFilter source;
        public Material cutMaterial;
        public Piece[] pieces;
    }
}
