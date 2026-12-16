using System;
using UnityEngine;
namespace CarSimulator {
 [Serializable] public class SourcePoint { public float x,y,z; public Vector3 Value=>new Vector3(x,y,z); }
 [Serializable] public class SourceBox { public float minX,maxX,minY,maxY,minZ,maxZ; }
 [Serializable] public class SourceShape {public int type;public float[] p,q,size,vertices;public float radius;public int[] triangles;}
 [Serializable] public class SourceBody {public float[] p,q;public float mass;public SourceShape[] shapes;}
 [Serializable] public class SourceProp:SourceBody {public int id,points;public string kind,node;public float minSpeed;public bool toy,explosive,indestructible,large,tree;}
 [Serializable] public class SourceBuilding {public string id,node;public SourceBox bounds;public SourceBody[] bodies;}
 [Serializable] public class SourceToy:SourceBody {public string node;}
 [Serializable] public class SourceActor {public string kind,node;public float[] p,home;public SourceBox bounds;}
 [Serializable] public class SourcePickup {public string kind,node;public float[] p;}
 [Serializable] public class SourceGate:SourcePoint {public int index;public float distance,nx,nz,width;public bool finish;}
 [Serializable] public class SourceCell:SourcePoint {public float distance;}
 [Serializable] public class SourceRace {public SourcePoint start;public float yaw;public SourcePoint[] points;public SourceGate[] gates,barriers;public SourceCell[] cells;}
 [Serializable] public class SourceDestruction {public SourcePoint start,board;public float yaw,duration;}
 [Serializable] public class SourceMapRect {public string id,label,kind;public float x,z,w,d;}
 [Serializable] public class SourceRoad {public float width;public SourcePoint[] points;}
 [Serializable] public class SourceLoop {public SourcePoint[] points;}
 [Serializable] public class SourceWorldData {public int version;public string source;public string[] models;public float cityScale,spawnYaw;public float[] spawn;public SourceProp[] props;public SourceBuilding[] buildings;public SourceToy[] toys;public SourceActor[] actors;public SourcePickup[] pickups;public SourceBody[] ground;public SourceMapRect[] minimap;public SourceRace race;public SourceDestruction destruction;public SourceRoad[] streets;public SourceLoop[] loops;}
}
