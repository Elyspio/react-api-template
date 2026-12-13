using MongoDB.Bson;
using MongoDB.Bson.Serialization;
using MongoDB.Bson.Serialization.Serializers;

namespace Example.Api.Adapters.Mongo.Technical;

/// <summary>Keep existing URLs and ObjectId storage compatible with older deployments.</summary>
internal sealed class TodoIdSerializer : StructSerializerBase<Guid>, IIdGenerator
{
	public static readonly TodoIdSerializer Generator = new();
	public bool IsEmpty(object id) => id is null || (Guid)id == Guid.Empty;
	public object GenerateId(object container, object document) => ToGuid(ObjectId.GenerateNewId());

	private static readonly GuidSerializer Uuid = new(GuidRepresentation.Standard);
	private static ReadOnlySpan<byte> LegacySuffix => [5, 5, 5, 5];

	public override Guid Deserialize(BsonDeserializationContext context, BsonDeserializationArgs args)
	{
		if (context.Reader.GetCurrentBsonType() != BsonType.ObjectId)
			return Uuid.Deserialize(context, args);

		return ToGuid(context.Reader.ReadObjectId());
	}

	private static Guid ToGuid(ObjectId id)
	{
		Span<byte> bytes = stackalloc byte[16];
		id.ToByteArray().CopyTo(bytes);
		LegacySuffix.CopyTo(bytes[12..]);
		return new Guid(bytes);
	}

	public override void Serialize(BsonSerializationContext context, BsonSerializationArgs args, Guid value)
	{
		var bytes = value.ToByteArray();
		if (bytes.AsSpan(12).SequenceEqual(LegacySuffix))
			context.Writer.WriteObjectId(new ObjectId(bytes[..12]));
		else
			// Preserve all 128 bits for non-legacy filters instead of matching a different ObjectId.
			Uuid.Serialize(context, args, value);
	}
}
