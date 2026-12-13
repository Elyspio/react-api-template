using Elyspio.Utils.Telemetry;
using Example.Api.Abstractions.Interfaces.Repositories;
using Example.Api.Abstractions.Models.Base;
using Example.Api.Abstractions.Models.Entities;
using Example.Api.Adapters.Mongo.Repositories.Base;
using Microsoft.Extensions.Logging;
using MongoDB.Driver;
using MongoDB.Driver.Linq;

namespace Example.Api.Adapters.Mongo.Repositories;

internal class TodoRepository(IMongoDatabase database, ILogger<BaseRepository<TodoEntity>> logger) : CrudRepository<TodoEntity, TodoBase>(database, logger),
	ITodoRepository
{
	public async Task<TodoEntity> Add(string label, string user)
	{
		using var trace = Logger.Trace($"{Log.F(user)} {Log.F(label)}");

		var entity = new TodoEntity
		{
			Checked = false,
			Label = label,
			User = user
		};
		await EntityCollection.InsertOneAsync(entity);

		trace.Exit($"{Log.F(entity.Id)}");

		return entity;
	}

	public async Task<List<TodoEntity>> GetAll(string user)
	{
		using var trace = Logger.Trace($"{Log.F(user)}");

		return await EntityCollection.AsQueryable().Where(x => x.User == user).ToListAsync();
	}

	public async Task<TodoEntity?> Check(Guid id, string user)
	{
		using var trace = Logger.Trace($"{Log.F(id)} {Log.F(user)}");

		var update = Builders<TodoEntity>.Update.Pipeline(
			new MongoDB.Bson.BsonDocument[] { MongoDB.Bson.BsonDocument.Parse("""{ "$set": { "checked": { "$not": ["$checked"] } } }""") });
		return await EntityCollection.FindOneAndUpdateAsync(
			todo => todo.User == user && todo.Id == id, update,
			new FindOneAndUpdateOptions<TodoEntity> { ReturnDocument = ReturnDocument.After });
	}

	public async Task<bool> Delete(Guid id, string user)
	{
		using var trace = Logger.Trace($"{Log.F(id)} {Log.F(user)}");

		var result = await EntityCollection.DeleteOneAsync(todo => todo.User == user && todo.Id == id);

		trace.Exit($"{Log.F(result.DeletedCount)}");

		return result.DeletedCount > 0;
	}
}
